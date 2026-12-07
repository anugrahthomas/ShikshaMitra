"""AI service — FastAPI, port 4004.

Speech-to-text with Whisper Tiny plus English<->Hindi translation in
both directions, plus Piper text-to-speech in the voice of the target
language (Milestone 4).

The media-service calls this service for every audio chunk (since
Milestone 2): transcription and translation for live subtitles, and
synthesis for the translated-voice clips it broadcasts to the room.
The gateway does not proxy it; the media-service talks to it directly.

Run from the ai/ directory:
    uvicorn service.main:app --reload --port 4004
"""

import logging
import os
import tempfile
from pathlib import Path

from dotenv import load_dotenv
from fastapi import FastAPI, File, HTTPException, UploadFile
from fastapi.responses import Response
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field

from . import models

load_dotenv()

logging.basicConfig(level=logging.INFO)
logger = logging.getLogger("ai-service")

MAX_AUDIO_MB = float(os.environ.get("MAX_AUDIO_MB", "25"))
MAX_AUDIO_BYTES = int(MAX_AUDIO_MB * 1024 * 1024)
ALLOWED_SUFFIXES = {".wav", ".mp3", ".m4a", ".webm", ".ogg", ".flac"}

app = FastAPI(title="last AI service", version="0.1.0")
app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        "http://localhost:5173",
        "http://127.0.0.1:5173",
        "http://localhost:3000",
        "http://127.0.0.1:3000",
    ],
    allow_methods=["*"],
    allow_headers=["*"],
)


class TranslateRequest(BaseModel):
    text: str = Field(min_length=1, max_length=5000)
    source_lang: str = "en"
    target_lang: str = "hi"


class TranslateResponse(BaseModel):
    original_text: str
    translated_text: str
    source_lang: str
    target_lang: str


@app.get("/health")
def health():
    return {
        "service": "ai-service",
        "ok": True,
        "whisper_model": models.WHISPER_MODEL,
        "translation_model": models.TRANSLATION_MODEL,
        "translation_model_hi_en": models.TRANSLATION_MODEL_HI_EN,
        "whisper_loaded": models.whisper_loaded(),
        "translator_loaded": models.translator_loaded(),
        "translator_hi_en_loaded": models.translator_loaded("hi", "en"),
        "piper_model": models.PIPER_VOICE,
        "piper_model_en": models.PIPER_VOICE_EN,
        "piper_loaded": models.piper_loaded(),
        "piper_en_loaded": models.piper_loaded("en"),
    }


@app.get("/languages")
def languages():
    # English and Hindi, both directions. Milestone 5 adds pa->en and
    # language detection.
    return {
        "pairs": [
            {"source": "en", "target": "hi", "source_name": "English", "target_name": "Hindi"},
            {"source": "hi", "target": "en", "source_name": "Hindi", "target_name": "English"},
        ]
    }


def _check_audio(file: UploadFile, data: bytes) -> str:
    suffix = Path(file.filename or "").suffix.lower()
    if suffix not in ALLOWED_SUFFIXES:
        raise HTTPException(
            status_code=400,
            detail="unsupported audio type: use one of " + ", ".join(sorted(ALLOWED_SUFFIXES)),
        )
    if len(data) > MAX_AUDIO_BYTES:
        raise HTTPException(
            status_code=413,
            detail="audio too large: max " + str(int(MAX_AUDIO_MB)) + " MB",
        )
    if not data:
        raise HTTPException(status_code=400, detail="empty audio file")
    return suffix


async def _write_temp_upload(file: UploadFile) -> str:
    """Validate and write an upload to a temp file; the caller deletes it."""
    data = await file.read()
    suffix = _check_audio(file, data)
    tmp = tempfile.NamedTemporaryFile(delete=False, suffix=suffix)
    tmp.write(data)
    tmp.close()
    return tmp.name


async def _transcribe_upload(file: UploadFile, language: str | None):
    tmp_name = await _write_temp_upload(file)
    try:
        return models.transcribe_audio(tmp_name, language=language)
    except HTTPException:
        raise
    except Exception as exc:  # model load / ffmpeg / decode failure
        logger.exception("transcription failed")
        raise HTTPException(status_code=500, detail="transcription failed: " + str(exc))
    finally:
        Path(tmp_name).unlink(missing_ok=True)


@app.post("/transcribe")
async def transcribe(file: UploadFile = File(...), language: str | None = None):
    """Transcribe an uploaded audio file. `language` is optional;
    without it Whisper auto-detects (usually 'en' for this service)."""
    result = await _transcribe_upload(file, language)
    return {
        "text": result["text"],
        "language": result["language"],
        "segments": result["segments"],
    }


@app.post("/translate", response_model=TranslateResponse)
async def translate(req: TranslateRequest):
    # English and Hindi, both directions (see GET /languages).
    if (req.source_lang, req.target_lang) not in models.TRANSLATION_MODELS:
        raise HTTPException(
            status_code=400,
            detail="supported pairs are en->hi and hi->en (see GET /languages)",
        )
    try:
        translated = models.translate_text(
            req.text, source=req.source_lang, target=req.target_lang
        )
    except Exception as exc:
        logger.exception("translation failed")
        raise HTTPException(status_code=500, detail="translation failed: " + str(exc))
    return TranslateResponse(
        original_text=req.text,
        translated_text=translated,
        source_lang=req.source_lang,
        target_lang=req.target_lang,
    )


@app.post("/transcribe-translate")
async def transcribe_translate(
    file: UploadFile = File(...),
    language: str | None = None,
    source: str = "en",
    target: str = "hi",
):
    """One call for the full flow: audio -> text in the source language
    -> text in the target language. Milestone 2's live subtitles call
    this via the media-service; the transcribe+translate step is
    serialised in models so only one speaker's chunk is processed at a
    time."""
    if (source, target) not in models.TRANSLATION_MODELS:
        raise HTTPException(
            status_code=400,
            detail="supported pairs are en->hi and hi->en (see GET /languages)",
        )
    tmp_name = await _write_temp_upload(file)
    try:
        return models.transcribe_translate_audio(
            tmp_name, language=language, source=source, target=target
        )
    except HTTPException:
        raise
    except Exception as exc:  # model load / ffmpeg / decode failure
        logger.exception("transcription failed")
        raise HTTPException(status_code=500, detail="transcription failed: " + str(exc))
    finally:
        Path(tmp_name).unlink(missing_ok=True)


class SynthesizeRequest(BaseModel):
    text: str = Field(min_length=1, max_length=1000)
    target_lang: str = Field(default="hi", pattern="^(hi|en)$")


@app.post("/synthesize")
async def synthesize(req: SynthesizeRequest):
    """Speak text with the Piper voice for the target language
    (Milestone 4, voice follows the subtitle pair). Returns WAV audio
    bytes. The media-service calls this once per subtitle chunk and
    broadcasts the clip to the room."""
    try:
        audio = models.synthesize_speech(req.text, language=req.target_lang)
    except Exception as exc:
        logger.exception("synthesis failed")
        raise HTTPException(status_code=500, detail="synthesis failed: " + str(exc))
    return Response(content=audio, media_type="audio/wav")


if __name__ == "__main__":
    import uvicorn

    uvicorn.run(
        "service.main:app",
        host=os.environ.get("HOST", "0.0.0.0"),
        port=int(os.environ.get("PORT", "4004")),
        reload=True,
    )
