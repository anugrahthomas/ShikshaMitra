# Milestone 4 — how to run and check it

## Install (once)

The AI service has one new dependency. From ai/ with the venv active, run:

  pip install -r requirements.txt

That pulls in piper-tts. The voice model itself is NOT in requirements —
it downloads on first synthesis (about 60 MB, hi_IN-pratham-medium, into
ai/voices/). No new TypeScript dependencies: the media-service and the
frontend use only what they already had.

## Tests (written, unrun — run these first)

  cd ai
  python -m pytest            # 15 tests (11 old + 4 new)
  cd ../backend/services/media-service
  npm test                    # 12 tests (7 old + 5 new)
  cd ../../../frontend
  npm test                    # 34 tests (32 old + 2 new)

## AI service check (no call needed)

Start the AI service (uvicorn service.main:app --reload --port 4004 from
ai/), then check health:

  curl http://localhost:4004/health

Expect piper_model hi_IN-pratham-medium and piper_loaded false (lazy —
the voice loads on first synthesis). Then synthesize a sentence:

  curl -X POST http://localhost:4004/synthesize -H 'Content-Type: application/json' -d '{"text": "Hello, how are you?"}' --output hindi.wav

Expect a WAV file back (200, audio/wav). First call is slow — it downloads
the voice, then synthesizes. Play hindi.wav to hear the voice. If it fails
with a phonemizer error: brew install espeak-ng and retry.

Note: the example above sends English text to the Hindi voice, which is
only a smoke test for the endpoint. Real Hindi text (Devanagari) is what
the media-service sends in a call.

## Two-tab check (the real test)

Services running: frontend :5173, media-service :4001, AI service :4004.
(The gateway and auth-service are not needed for this check; join as a
guest.)

1. Open two tabs, same room, both with mic allowed.
2. Tab A: turn captions ON, then speak a short English sentence.
   Expect: the subtitle appears in both tabs (English above, Hindi below)
   about 5-6s after you speak.
3. Tab B: tap the Ear button (it turns sky-blue). Speak again in tab A.
   Expect: about 1s after the subtitle, tab B plays the Hindi sentence
   out loud, and tab A's live voice ducks (goes quiet) while the clip
   plays, then comes back.
4. Tab B: tap Ear again (blue off). Speak in tab A.
   Expect: subtitle still appears, no Hindi audio, no ducking.
5. Both tabs with Ear off, speak in tab A.
   Expect: subtitles only. The media-service logs show no synthesis
   attempt — nothing is synthesized when nobody wants audio.
6. Mute in tab A (mic off). Expect: no new subtitles, no new clips.

## If it does not work

- No subtitle at all: Milestone 2 is broken, not M4 — check the AI
  service health and that captions are on in the speaking tab.
- Subtitle but no audio: check the Ear button is on in the listening tab;
  check the AI service logs for a synthesis error; check the media-service
  logs for subtitle audio failed. A failed synthesis never blocks the
  subtitle, so this failure mode is silent by design — the logs are where
  it shows up.
- Audio plays but the wrong voice or garbled Hindi: the voice is
  PIPER_VOICE in the AI service env (default hi_IN-pratham-medium).
- Audio plays in the wrong tab: the toggle is per-listener. The tab that
  hears Hindi is the tab with Ear on, not the tab that spoke.
