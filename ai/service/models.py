"""Model loading for the AI service (Milestone 1).

All three models load lazily on first use, not at import time, so the
server starts fast and /health answers immediately. The first use of
each triggers a download (Whisper tiny ~75 MB, opus-mt-en-hi and
opus-mt-hi-en ~300 MB each, Piper voices ~60 MB each) and takes a
while — the logs say so while it happens.

Everything runs on CPU by default. That is the safe choice on a MacBook
Air: Whisper with fp16 and the transformers models are both flaky on
Apple MPS in places, and tiny is fast enough on CPU for short clips.
"""

import io
import logging
import os
import subprocess
import sys
import threading
import torch
import wave
from pathlib import Path

logger = logging.getLogger("ai-service.models")

WHISPER_MODEL = os.environ.get("WHISPER_MODEL", "tiny")
TRANSLATION_MODEL = os.environ.get(
    "TRANSLATION_MODEL", "Helsinki-NLP/opus-mt-en-hi"
)
TRANSLATION_MODEL_HI_EN = os.environ.get(
    "TRANSLATION_MODEL_HI_EN", "Helsinki-NLP/opus-mt-hi-en"
)
TRANSLATION_MODELS = {
    ("en", "hi"): TRANSLATION_MODEL,
    ("hi", "en"): TRANSLATION_MODEL_HI_EN,
}
PIPER_VOICE = os.environ.get("PIPER_VOICE", "hi_IN-pratham-medium")
# Where voice models live; empty means ai/voices/ next to this package.
PIPER_VOICES_DIR = os.environ.get("PIPER_VOICES_DIR", "")
PIPER_VOICE_EN = os.environ.get("PIPER_VOICE_EN", "en_US-lessac-medium")
PIPER_VOICES = {"hi": PIPER_VOICE, "en": PIPER_VOICE_EN}

_whisper_model = None
_whisper_lock = threading.Lock()
_translators = {}
_translator_lock = threading.Lock()

# One live-subtitle chunk at a time (Milestone 2 pulls Milestone 3's
# "process one speaker at a time" rule into the AI service): concurrent
# chunks from different rooms serialise here instead of thrashing the CPU.
_processing_lock = threading.Lock()

_piper_voices = {}
_piper_lock = threading.Lock()


def piper_loaded(language: str = "hi") -> bool:
    return language in _piper_voices


def get_piper_voice(language: str = "hi"):
    """Load (once) and return the Piper voice for a target language.

    One voice per language: hi uses hi_IN-pratham-medium, en uses
    en_US-lessac-medium. The voice model (~60 MB) downloads on first use
    into ai/voices/ via the piper download module — the same lazy
    pattern as the other models.
    """
    if language not in PIPER_VOICES:
        raise ValueError("unsupported voice language: " + language)
    if language in _piper_voices:
        return _piper_voices[language]
    with _piper_lock:
        if language in _piper_voices:
            return _piper_voices[language]
        from piper import PiperVoice

        voice_name = PIPER_VOICES[language]
        voices_dir = (
            Path(PIPER_VOICES_DIR)
            if PIPER_VOICES_DIR
            else Path(__file__).resolve().parents[1] / "voices"
        )
        voices_dir.mkdir(parents=True, exist_ok=True)
        model_path = voices_dir / (voice_name + ".onnx")
        if not model_path.exists():
            logger.info("downloading Piper voice %s (first run, ~60 MB)...", voice_name)
            subprocess.run(
                [sys.executable, "-m", "piper.download_voices", voice_name],
                cwd=str(voices_dir),
                check=True,
            )
            logger.info("Piper voice %s downloaded", voice_name)
        _piper_voices[language] = PiperVoice.load(str(model_path))
        logger.info("Piper voice %s loaded", voice_name)
        return _piper_voices[language]


def whisper_loaded() -> bool:
    return _whisper_model is not None


def translator_loaded(source: str = "en", target: str = "hi") -> bool:
    return (source, target) in _translators


def get_whisper_model():
    """Load (once) and return the Whisper model."""
    global _whisper_model
    if _whisper_model is not None:
        return _whisper_model
    with _whisper_lock:
        if _whisper_model is not None:
            return _whisper_model
        logger.info("loading Whisper model %s (first run downloads it)...", WHISPER_MODEL)
        import whisper

        _whisper_model = whisper.load_model(WHISPER_MODEL, device="cpu")
        logger.info("Whisper model %s loaded", WHISPER_MODEL)
        return _whisper_model


def get_translator(source: str = "en", target: str = "hi"):
    """Load (once) and return the translator for one pair.

    Returns a (tokenizer, model) pair, not a pipeline: transformers v5
    removed the translation pipelines, so the MarianMT model is called
    directly with model.generate(). Same models, same weights — only the
    wrapper changed. Works on v4 and v5. One pair per model: en->hi uses
    opus-mt-en-hi, hi->en uses opus-mt-hi-en.
    """
    pair = (source, target)
    if pair not in TRANSLATION_MODELS:
        raise ValueError("unsupported translation pair: " + source + "->" + target)
    if pair in _translators:
        return _translators[pair]
    with _translator_lock:
        if pair in _translators:
            return _translators[pair]
        model_name = TRANSLATION_MODELS[pair]
        logger.info(
            "loading translation model %s (first run downloads it)...", model_name
        )
        from transformers import MarianMTModel, MarianTokenizer

        tokenizer = MarianTokenizer.from_pretrained(model_name)
        model = MarianMTModel.from_pretrained(model_name)
        model.eval()
        _translators[pair] = (tokenizer, model)
        logger.info("translation model %s loaded", model_name)
        return _translators[pair]


def transcribe_audio(path: str, language: str | None = None) -> dict:
    """Transcribe an audio file with Whisper.

    Returns the raw Whisper result dict (text, language, segments).
    fp16=False because the model runs on CPU; language=None lets
    Whisper auto-detect (Milestone 5 makes this explicit).
    """
    model = get_whisper_model()
    result = model.transcribe(path, language=language, fp16=False)
    return {
        "text": (result.get("text") or "").strip(),
        "language": result.get("language"),
        "segments": [
            {
                "start": round(float(s.get("start", 0)), 2),
                "end": round(float(s.get("end", 0)), 2),
                "text": (s.get("text") or "").strip(),
            }
            for s in result.get("segments", [])
        ],
    }


def translate_text(text: str, source: str = "en", target: str = "hi") -> str:
    """Translate text between English and Hindi. Only en->hi and hi->en
    are supported for now."""
    tokenizer, model = get_translator(source, target)
    inputs = tokenizer(
        text, return_tensors="pt", padding=True, truncation=True, max_length=512
    )
    with torch.no_grad():
        outputs = model.generate(**inputs, max_length=512)
    return (tokenizer.decode(outputs[0], skip_special_tokens=True) or "").strip()


def transcribe_translate_audio(
    path: str, language: str | None = None, source: str = "en", target: str = "hi"
) -> dict:
    """One live-subtitle chunk: transcribe, then translate.

    Empty transcripts skip the translation call and return empty strings.
    Returns the combined shape the /transcribe-translate endpoint serves.
    The source language is passed to Whisper as a hint so it does not
    have to guess between English and Hindi.
    """
    with _processing_lock:
        result = transcribe_audio(path, language=language or source)
        original = result["text"]
        translated = translate_text(original, source, target) if original else ""
        return {
            "original_text": original,
            "translated_text": translated,
            "language": result["language"],
            "segments": result["segments"],
        }


def synthesize_speech(text: str, language: str = "hi") -> bytes:
    """Speak text with the Piper voice for the target language. Returns
    WAV bytes (16-bit mono, at the voice sample rate, usually 22050 Hz).

    Runs under the shared processing lock, so synthesis never overlaps
    another chunk's transcription — one speaker's audio at a time.
    """
    with _processing_lock:
        voice = get_piper_voice(language)
        buf = io.BytesIO()
        with wave.open(buf, "wb") as wav_file:
            voice.synthesize_wav(text, wav_file)
        return buf.getvalue()
