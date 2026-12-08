# Working — Milestone 2: live translated subtitles (5 Nov 2026)

## What it does

While you are in a call, tap the captions button in the Controls bar.
Your mic is recorded in 4-second chunks; each chunk is transcribed to
English and translated to Hindi, and the subtitle appears for everyone
in the room who also has subtitles on: your name, the English you said,
and the Hindi translation below it. Each subtitle stays about 8 seconds.

The language selector next to the captions button shows English to
Hindi — the only pair the AI service supports. More pairs arrive in
Milestone 5.

## Services that must be running

- Frontend: npm run dev (Vite, port 5173).
- Media-service: npm run dev (port 4001). Needs AI_SERVICE_URL set if
  the AI service is not on http://localhost:4004 (default).
- AI service: from ai/, uvicorn service.main:app --reload --port 4004.
  First transcription downloads Whisper tiny (~75 MB) and the
  translation model (~300 MB) and takes a few minutes.

The gateway and auth-service are not needed for subtitles. Signed-in
users join with their token as before; guests work too.

## How to test it (two tabs, same room)

1. Start the three services above.
2. Open the app in two tabs (or two browsers) and join the same room
   with different names.
3. In tab A, tap the captions button so it turns green. Speak a clear
   English sentence.
4. Expect, a few seconds later, a subtitle in both tabs: your name,
   the English sentence, and its Hindi translation.
5. Tap captions off in tab A: subtitles stop and the list clears.
6. Mute the mic in tab A while subtitles are on: capture stops, no
   subtitles appear. Unmute: capture resumes.
7. Speak in tab B while tab A is also speaking: only one speaker's
   subtitles appear at a time (the other chunk gets "busy" and is
   skipped; the next chunk follows).

## Unit tests

- Media-service: npm test (7 tests).
- Frontend: npm test (32 tests).
- AI service: python -m pytest (11 tests, models mocked).

## If it does not work

- No subtitles anywhere: is the AI service running? Check
  curl http://localhost:4004/health — ok should be true. The
  media-service logs "audio-chunk failed" with the reason when the AI
  service is down or returns an error; other call features keep working.
- Subtitles in one tab only: the other tab must also have captions on —
  display is a per-listener choice.
- Subtitles lag or skip: each chunk takes about 1-2s to transcribe on
  CPU plus the 4s chunk window, so expect roughly 5-6s from speaking to
  subtitle. Skipped chunks while someone else is speaking are normal
  ("busy"), not an error.
- Nothing when you whisper: the silence gate drops chunks whose loudest
  moment stays below RMS 0.02. Speak at normal volume, or lower
  SUBTITLE_SILENCE_RMS in frontend/src/call/subtitles.ts.
- Wrong language in the transcript: Whisper auto-detects; M1/M2 assume
  English speech. Language detection is Milestone 5.
