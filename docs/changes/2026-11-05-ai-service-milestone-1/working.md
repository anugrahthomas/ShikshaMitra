# Working — AI service, Milestone 1

## How to use it

Start the service, then send it audio or text:

```bash
cd ai
source .venv/bin/activate
uvicorn service.main:app --reload --port 4004
```

- Translate text:

```bash
curl -X POST http://localhost:4004/translate \
  -H 'Content-Type: application/json' \
  -d '{"text": "Hello, how are you?", "source_lang": "en", "target_lang": "hi"}'
```

- Transcribe + translate a recording in one call:

```bash
curl -X POST http://localhost:4004/transcribe-translate -F 'file=@sample.wav'
```

Response: `original_text` (spoken English), `translated_text` (Hindi),
`language` (what Whisper detected), and `segments[]` with start/end
timestamps per chunk — the timestamps are what Milestone 2 will use
for live subtitles.

## How it works (short version)

- `service/main.py` is a plain FastAPI app. Audio uploads are capped
at 25 MB and restricted to wav/mp3/m4a/webm/ogg/flac, written to a temp
file, transcribed, and the temp file is deleted.
- `service/models.py` loads the models lazily with locks: the first
transcription loads Whisper tiny, the first translation loads
opus-mt-en-hi. `/health` reports `whisper_loaded` /
`translator_loaded` so you can see what is in memory.
- Everything runs on CPU. Whisper is called with `fp16=False` (CPU
requirement) and the translator pipeline with `device=-1` (CPU).

## Limits

- English → Hindi only. Any other pair returns 400.
- Short clips work best: Whisper tiny is fast on CPU for seconds-long
audio and slow on minutes-long audio; uploads cap at 25 MB.
- Translation input caps at 5000 characters per request.
- No auth on the service yet: it is a local dev service on :4004.
Localhost-only CORS (frontend :5173, gateway :3000) is set, but do not
expose the port publicly.
- First request after a restart is slow (model load). Later requests
reuse the loaded models.

## How to run / verify

Full runbook: `ai/README.md`. Quick version:

```bash
brew install ffmpeg
cd ai && python3 -m venv .venv && source .venv/bin/activate
pip install -r requirements.txt
uvicorn service.main:app --reload --port 4004
python3 scripts/smoke_test.py sample.wav
```

Healthy: `/health` returns ok, the smoke test prints Hindi for
"Hello, how are you?" and the spoken English + Hindi for the sample.

## If it does not work

- `ffmpeg not found`: `brew install ffmpeg`, restart the service.
- First request hangs: it is downloading a model (~75 MB Whisper,
~300 MB translator). Watch the logs.
- `pip install` fails on torch: use Python 3.10–3.13 and
`pip install -U pip` first.
- `413` on upload: the file is over 25 MB — trim it or raise
`MAX_AUDIO_MB` in `.env`.
