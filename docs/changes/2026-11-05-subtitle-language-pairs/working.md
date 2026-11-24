# Subtitle language pairs — how to run and check it

## Tests (written, unrun — run these first)

  cd ai
  python -m pytest            # 19 tests (16 old + 3 new)
  cd ../backend/services/media-service
  npm test                    # 12 tests (same count, pair assertions updated)
  cd ../../../frontend
  npm test                    # 36 tests (34 old + 2 new)

## AI service checks (no call needed)

Start the AI service (uvicorn service.main:app --reload --port 4004 from
ai/), then check the pairs endpoint:

  curl http://localhost:4004/languages

Expect both pairs, en-to-hi and hi-to-en. Then the reverse translation
(first call is slow — it downloads opus-mt-hi-en, about 300 MB):

  curl -X POST http://localhost:4004/translate -H 'Content-Type: application/json' -d '{"text": "Hello, how are you?", "source_lang": "hi", "target_lang": "en"}'

Note: that sends English text with hi as the source, which is only a
smoke test for the endpoint wiring, not a real translation. A real Hindi
sentence is what the model expects for hi-to-en. And the rejection check:

  curl -X POST http://localhost:4004/translate -H 'Content-Type: application/json' -d '{"text": "Hello", "source_lang": "en", "target_lang": "fr"}'

Expect a 400 naming both supported pairs.

## Two-tab check (the real test)

Services running: frontend :5173, media-service :4001, AI service :4004.
(The gateway and auth-service are not needed; join as a guest.)

English to Hindi (as before):
1. Two tabs, same room, mic allowed. Tab A: captions ON, selector on
   English to Hindi, speak a short English sentence.
2. Expect: the subtitle appears in both tabs about 5-6s later, labelled
   ENGLISH above the original and HINDI above the translation.

Hindi to English:
3. Tab A: change the selector to Hindi to English (captions stay on),
   speak a short Hindi sentence.
4. Expect: the subtitle appears in both tabs, labelled HINDI above the
   original and ENGLISH above the translation. First Hindi chunk is slow
   while opus-mt-hi-en downloads.
5. Tab B: turn captions off. Speak in tab A. Expect: no subtitle in
   tab B (display is per-listener), subtitle still in tab A.
6. Mute in tab A. Expect: no new subtitles.

## If it does not work

- No subtitle in either direction: check the media-service terminal for
  audio-chunk failed and paste that line. Check the AI service is up with
  the languages curl above.
- English to Hindi works but Hindi to English does not: the hi-to-en
  model download is the likely cause — check the AI service logs for the
  loading line and any download error. The first call takes minutes on a
  slow connection.
- Wrong direction (Hindi shown as the translation of English speech):
  the selector in the speaking tab decides the pair. Check it is set to
  the language actually being spoken.
