# Change — AI service, Milestone 1 (5 Nov 2026)

## What changed

First AI work in the `last` project: a new Python FastAPI service in
the previously empty `ai/` folder. It transcribes speech with Whisper
Tiny and translates English → Hindi, returning translated text. This is
Milestone 1 of the six-milestone AI plan the user set out the same day
(see `ai/README.md` for the full roadmap).

Port **4004** (gateway 3000, media 4001, auth 4002, email 4003).

## Files created

- `ai/requirements.txt` — fastapi, uvicorn, openai-whisper, transformers,
sentencepiece, torch, python-multipart, python-dotenv.
- `ai/.env.example` — HOST/PORT, WHISPER_MODEL, TRANSLATION_MODEL,
MAX_AUDIO_MB.
- `ai/service/__init__.py` — empty package marker.
- `ai/service/models.py` — lazy loading of Whisper tiny + the
Helsinki-NLP/opus-mt-en-hi translator, `transcribe_audio()` and
`translate_text()`.
- `ai/service/main.py` — FastAPI app: `GET /health`, `GET /languages`,
`POST /transcribe`, `POST /translate`, `POST /transcribe-translate`.
- `ai/scripts/smoke_test.py` — stdlib-only smoke test (health +
translate, plus audio flow when given a file).
- `ai/README.md` — setup, run, endpoints, curl examples, troubleshooting,
and the Milestones 2–6 outlook.

## What deliberately did not change

- No gateway proxy yet: the service is standalone on :4004. Milestone 2
adds `/api/ai/*` proxying (and the React integration).
- No React changes, no media-service changes, no Socket.IO events yet —
those are Milestones 2–3.
- No other language pairs: `/translate` rejects anything but en → hi
in Milestone 1 (Milestone 5 adds hi → en and pa → en).
- No Piper / SeamlessM4T / GPU work: Milestones 4 and 6.

## Verification status

- Files written on the Mac; nothing installed, run, or tested by the
assistant (files-only access — the user runs the runbook).
- To verify: follow `ai/README.md` (venv, pip install, ffmpeg, run on
:4004), then `python3 scripts/smoke_test.py` and
`python3 scripts/smoke_test.py sample.wav` with a short English
recording.
