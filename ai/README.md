# AI service — Milestone 1

Python FastAPI service on port **4004**: Whisper Tiny speech-to-text
plus English-Hindi translation in both directions. Standalone for now —
the React app and the gateway do not call it yet (Milestone 2).

## Prerequisites (Mac, one-time)

```bash
brew install ffmpeg python@3.12   # ffmpeg is required by Whisper
python3 --version                 # needs 3.10+
```

## Setup

```bash
cd ai
cp .env.example .env             # optional — defaults already work
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt  # big: torch + whisper + transformers
```

`pip install` takes a while (torch is large). First run also downloads
the models: Whisper tiny ~75 MB, opus-mt-en-hi ~300 MB, opus-mt-hi-en
~300 MB (on first Hindi-to-English use), Piper Hindi voice ~60 MB (on
first synthesis, into `ai/voices/`), Piper English voice
`en_US-lessac-medium` ~60 MB (on first hi-to-en synthesis, into
`ai/voices/`).

## Run

```bash
cd ai
source .venv/bin/activate
uvicorn service.main:app --reload --port 4004
```

Docs (Swagger UI): http://localhost:4004/docs

## Endpoints

| Method | Path | Description |
| ------ | ---- | ----------- |
| GET | `/health` | service status + whether each model is loaded |
| GET | `/languages` | supported pairs (en → hi and hi → en) |
| POST | `/transcribe` | multipart audio file → `{ text, language, segments[] }` |
| POST | `/translate` | JSON `{ text, source_lang, target_lang }` (en → hi or hi → en) → translated text |
| POST | `/transcribe-translate` | audio file (+ optional `?source=&target=`, en → hi or hi → en) → `{ original_text, translated_text, language, segments[] }` |
| POST | `/synthesize` | JSON `{ text, target_lang }` (hi or en, default hi, max 1000 chars) → WAV audio bytes, spoken in the voice for the target language |

Audio: wav / mp3 / m4a / webm / ogg / flac, max 25 MB (see `MAX_AUDIO_MB`).
Models load lazily on first use, so the first request is slow (model
download + load) and later ones are fast. Check `/health`:
`whisper_loaded` / `translator_loaded` / `piper_loaded` tell you what
is in memory (`piper_model` names the voice, default
hi_IN-pratham-medium).

## Test it

```bash
# 1. Health + translation only (loads the Hindi model on first run)
python3 scripts/smoke_test.py

# 2. Full flow with a real recording (short, clear English speech)
python3 scripts/smoke_test.py sample.wav

# 3. Unit tests (fast — the models are mocked, no downloads needed)
pip install -r requirements-test.txt
python -m pytest
```

Or with curl:

```bash
curl -X POST http://localhost:4004/translate \
  -H 'Content-Type: application/json' \
  -d '{"text": "Hello, how are you?", "source_lang": "en", "target_lang": "hi"}'

curl -X POST http://localhost:4004/transcribe-translate \
  -F 'file=@sample.wav'
```

Healthy output: `/translate` returns Hindi text for "Hello, how are
you?"; `/transcribe-translate` returns the spoken English in
`original_text` and its Hindi in `translated_text`.

## Milestone 4 — translated voice (AI service half)

`piper-tts` is in `requirements.txt`. The first synthesis downloads
the Hindi voice (default `hi_IN-pratham-medium`, ~60 MB) into
`ai/voices/`; change the voice with `PIPER_VOICE` in `.env`
(alternatives: `hi_IN-priyamvada-medium`, `hi_IN-rohan-medium`). The
voice follows the subtitle pair: `target_lang` hi speaks with the Hindi
voice, `target_lang` en speaks with the English voice (default
`en_US-lessac-medium`, ~60 MB on first hi-to-en synthesis, into
`ai/voices/`; change it with `PIPER_VOICE_EN` in `.env`).

```bash
curl -X POST http://localhost:4004/synthesize \
  -H 'Content-Type: application/json' \
  -d '{"text": "नमस्ते, आप कैसे हैं?"}' --output hindi.wav
```

`POST /synthesize` takes JSON `{ "text", "target_lang" }` (max 1000
chars; `target_lang` is hi or en, default hi) and returns `audio/wav`
(16-bit mono, usually 22050 Hz) spoken in the voice for the target
language. The media-service calls it once per subtitle chunk and
broadcasts the clip to the room.
Synthesis runs under the shared processing lock, so it never overlaps
another chunk's transcription. If synthesis fails with a phonemizer
error, install espeak-ng (`brew install espeak-ng`) and retry.

## Troubleshooting

- `ffmpeg not found` / Whisper errors: `brew install ffmpeg`, then
restart the service.
- First request hangs for minutes: it is downloading a model. Watch
the server logs for "loading Whisper model..." / "loading translation
model...".
- `torch` install fails: make sure the venv uses Python 3.10–3.13 and
upgrade pip first (`pip install -U pip`).
- Port 4004 busy: change `PORT` in `.env` (gateway uses 3000, media
4001, auth 4002, email 4003, AI 4004).

## What is next (Milestones 2–6)

- **M2 — React integration:** language selector, Socket.IO events,
translated subtitles (original + translated text).
- **M3 — mediasoup integration:** capture local mic audio separately,
send frames to Node.js, one speaker at a time, authenticated
participants.
- **M4 — Translated voice:** Piper Hindi TTS, stream translated audio
to React, original/translated toggle.
- **M5 — Multilingual:** Punjabi → English, language detection, shared
translated streams (Hindi → English is done).
- **M6 — Future upgrade:** SeamlessM4T provider, GPU server, continuous
translated RTP publishing, multi-speaker load tests.
