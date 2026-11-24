# Flow — Milestone 1 request paths

## POST /transcribe (audio -> English text)

1. Client uploads a multipart audio file (optional `language` query
param; without it Whisper auto-detects).
2. `main.py` reads the bytes, checks the suffix is one of
wav/mp3/m4a/webm/ogg/flac (400 otherwise) and the size is under
`MAX_AUDIO_MB` (413 otherwise).
3. The bytes go to a temp file (suffix preserved, so ffmpeg can sniff
the format); the temp file is deleted in a `finally`.
4. `models.transcribe_audio()` gets the Whisper model (loading it on
first use, behind a lock) and calls `transcribe(path, fp16=False)`.
5. Response: `{ text, language, segments[] }` with per-segment
start/end/text.

## POST /translate (English text -> Hindi text)

1. Client posts JSON `{ text, source_lang, target_lang }`.
2. `main.py` rejects anything but en -> hi with 400 (Milestone 1
scope; see GET /languages).
3. `models.translate_text()` gets the translator pipeline (loading
Helsinki-NLP/opus-mt-en-hi on first use, behind a lock) and runs it
with `max_length=512`.
4. Response: `{ original_text, translated_text, source_lang,
target_lang }`.

## POST /transcribe-translate (audio -> English + Hindi)

1. Same upload checks and temp-file handling as `/transcribe`.
2. Transcribe first; if the transcript is empty, return empty
original/translated text immediately (no pointless translation call).
3. Otherwise translate the full transcript and return
`{ original_text, translated_text, language, segments[] }`.

## GET /health and GET /languages

- `/health` returns service status, the configured model names, and
`whisper_loaded` / `translator_loaded` — the only place that shows
whether the lazy models are in memory yet.
- `/languages` lists the supported pairs (M1: en -> hi only).

## Failure paths

- Service down: connection refused — start it (`ai/README.md`).
- Model download/load failure (no disk, no network, bad torch): the
request fails with 500 and the stack trace in the server log.
- Unsupported audio type / oversize / empty file: 400 / 413 / 400 with
a plain detail message.
- Empty transcript (silence / unintelligible audio):
`/transcribe-translate` returns empty strings instead of erroring.
