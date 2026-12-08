# Subtitle language pairs — English and Hindi, both directions

## What changed

Subtitles were English to Hindi only. Now the selector offers both
pairs, source to target, where the source is the language actually being
spoken: English to Hindi, and Hindi to English. For now only those two
languages — no other language, no auto-detection. That is the design the
user asked for: whatever is original, then the target.

The subtitle overlay now labels each line with its language: a small
uppercase label above the original text (English or Hindi) and one above
the translated text, so a Hindi to English subtitle reads as Hindi on top
and English below, and the other way round for English to Hindi.

## Files

AI service (ai/)

- service/models.py — a second translator, opus-mt-hi-en, alongside
  opus-mt-en-hi. TRANSLATION_MODELS maps each pair to its model.
  get_translator takes source and target, validates the pair, and caches
  one loaded model per pair. translate_text takes source and target.
  transcribe_translate_audio takes source and target and passes the
  source to Whisper as the language hint, so Whisper does not have to
  guess between English and Hindi.
- service/main.py — /languages lists both pairs. /translate accepts both
  pairs (400 otherwise). /transcribe-translate accepts source and target
  query params (defaults en/hi) and validates the pair before writing the
  temp file. /health reports translation_model_hi_en and
  translator_hi_en_loaded alongside the en-to-hi fields.
- .env.example — TRANSLATION_MODEL_HI_EN.
- README.md — pairs documented everywhere; first use of hi-to-en
  downloads opus-mt-hi-en (about 300 MB); the M5 line now says hi-to-en
  is done and Punjabi plus detection remain.

Media-service (backend/services/media-service/)

- src/signaling/validation.ts — isSupportedSubtitlePair accepts en-to-hi
  and hi-to-en, rejects everything else including same-language pairs.
- src/signaling/subtitles.ts — transcribeChunk takes source and target
  and sends them as query params to /transcribe-translate.
- src/signaling/socket.ts — the audio-chunk handler passes the payload
  pair to transcribeChunk, broadcasts the subtitle with the real pair
  instead of hardcoded en/hi, and the validation error now names both
  pairs. synthesizeSpeech is untouched — the voice step comes later.
- README.md — audio-chunk row notes both directions.

Frontend (frontend/)

- src/call/protocol.ts — SUBTITLE_PAIRS gained hi-to-en. The comment now
  says Milestone 5 is language detection and pa-to-en.
- src/store/callSlice.ts — state gained subtitleSource (default en);
  subtitlesChanged payload is now on, source, target. SubtitleState
  gained source and target fields so the type matches what the engine
already spreads in.
- src/call/engine.ts — setSubtitles takes on, source, target; the
  audio-chunk emit sends the real source instead of hardcoded en;
  callActions.setSubtitles takes the pair; leave resets source and
  target to en/hi.
- src/components/Video/Controls.tsx — props are subtitleSource plus
  onSubtitlePairChange(source, target); the select value is the pair key
  (source-target) and looks the pair up in SUBTITLE_PAIRS; the Captions
  button title is pair-aware too.
- src/pages/CallPage.tsx — passes subtitleSource and rewires both
  handlers to the pair form.
- src/components/Video/SubtitleOverlay.tsx — language labels above each
  line, resolved from SUBTITLE_PAIRS with a fallback to the raw code.

## Tests (written, unrun)

- AI: 19 pytest tests (14 API + 5 models), up from 16. New: hi-to-en
  translate success (mocked), en-to-fr rejected with 400, languages
  lists both pairs, health reports the hi-to-en fields, and a models
  test that transcribe_translate_audio passes the hi/en pair through to
  translate_text. The mocks were updated for the new signatures.
- Media-service: 12 Vitest tests, same count — the pair test now asserts
  hi-to-en accepted and en-to-en, hi-to-hi, en-to-fr, fr-to-en, pa-to-en
  rejected.
- Frontend: 36 Vitest tests (34 old + 2 new). New: switching the pair
  updates both fields, and SUBTITLE_PAIRS is exactly the two pairs.

## Behaviour notes

- First hi-to-en use downloads opus-mt-hi-en (about 300 MB) on the AI
  service, like the first en-to-hi use did. Each pair loads once and
  stays loaded.
- Whisper gets the source language as a hint now, which should make
  Hindi speech transcribe more reliably than auto-detect did.
- The pair is chosen by the speaker: the speaking tab's selector decides
  the direction for the whole room's subtitles. Listeners still choose
  for themselves whether to display them.

## Known gap (voice step, not this one)

The translated voice still always uses the Hindi Piper voice. In a
Hindi to English call, turning Ear on would speak the English
translation with the Hindi voice, which will sound wrong. The voice step
must make /synthesize pick the voice by target language (Hindi voice
for hi, English voice for en) before Ear is meaningful in both
directions.
