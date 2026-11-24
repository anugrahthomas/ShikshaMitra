# Voice follows the pair — how to run and check it

## Tests (written, unrun — run these first)

  cd ai
  python -m pytest            # 22 tests (19 old + 3 new)
  cd ../backend/services/media-service
  npm test                    # 12 tests, unchanged
  cd ../../../frontend
  npm test                    # 36 tests, unchanged

## AI service checks (no call needed)

Start the AI service (uvicorn service.main:app --reload --port 4004 from
ai/), then check the English voice end to end (first call is slow — it
downloads en_US-lessac-medium, about 60 MB):

  curl -X POST http://localhost:4004/synthesize -H 'Content-Type: application/json' -d '{"text": "Hello, how are you?", "target_lang": "en"}' -o en.wav

Expect a WAV file back (check with file en.wav). Play it — it should be
an English voice speaking English. Then the Hindi default:

  curl -X POST http://localhost:4004/synthesize -H 'Content-Type: application/json' -d '{"text": "Hello, how are you?"}' -o hi.wav

Expect a WAV file in the Hindi voice (the default target_lang is hi).
And the rejection check:

  curl -X POST http://localhost:4004/synthesize -H 'Content-Type: application/json' -d '{"text": "Hello", "target_lang": "fr"}'

Expect a 422.

## Two-tab check (the real test)

Services running: frontend :5173, media-service :4001, AI service :4004.

English to Hindi (as before):
1. Two tabs, same room, mic allowed. Tab A: captions ON, selector on
   English to Hindi, speak a short English sentence. Tab B: Ear ON.
2. Expect: subtitle appears, then the Hindi clip plays in tab B about
   a second later. The Ear button in tab B reads "Hear the original
   audio" while it is on.

Hindi to English:
3. Tab A: change the selector to Hindi to English (captions stay on),
   speak a short Hindi sentence. Tab B: Ear stays on.
4. Expect: subtitle appears with HINDI then ENGLISH labels, then an
   English voice speaks the English translation in tab B. First Hindi
   chunk is slow while the English voice downloads.
5. Hover the Ear button in either tab: it should read "Hear the
   translated English voice" when the pair is hi-to-en, and "Hear the
   translated Hindi voice" when it is en-to-hi.

## If it does not work

- English voice sounds wrong or silent: check the AI service logs for
  the download line and any error while loading en_US-lessac-medium.
  The first synthesis takes a while on a slow connection.
- Subtitle arrives but no clip: check the media-service terminal for
  "subtitle audio failed" and paste that line. Check Ear is on in the
  listening tab — synthesis only runs when at least one peer wants it.
- Clip speaks Hindi in a hi-to-en call: the media-service is on an old
  build — restart it so it picks up the target_lang change.
