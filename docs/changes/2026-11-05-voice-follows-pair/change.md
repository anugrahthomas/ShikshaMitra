# Voice follows the subtitle pair

## What changed

The translated voice always used the Hindi Piper voice, even in a
Hindi to English call, where it spoke English text with a Hindi voice.
Now the voice follows the same pair as the subtitles: Hindi voice when
the target is Hindi, English voice when the target is English.

The English voice is en_US-lessac-medium, Piper's standard English
voice, same quality tier as the Hindi voice. It is env-overridable via
PIPER_VOICE_EN, same pattern as PIPER_VOICE for Hindi. Nothing about
the call flow changed: synthesis is still once per chunk, still gated
on at least one listener having Ear on, still broadcast with the
subtitle id.

## Files

AI service (ai/)

- service/models.py — PIPER_VOICE_EN and a PIPER_VOICES map (hi and en).
  The single _piper_voice cache is now a per-language _piper_voices dict.
  piper_loaded and get_piper_voice take a language (default hi, so old
  callers keep working); get_piper_voice validates the language, downloads
  the voice on first use into ai/voices/ if it is missing, and caches it
  per language. synthesize_speech takes language (default hi) and loads
  the voice for it.
- service/main.py — SynthesizeRequest gained target_lang (hi or en,
  default hi; anything else is a 422 from the pattern). /synthesize passes
  it through to synthesize_speech. /health reports piper_model_en and
  piper_en_loaded alongside the Hindi fields.
- .env.example — PIPER_VOICE_EN.
- README.md — /synthesize takes target_lang; first use of the English
  voice downloads en_US-lessac-medium (about 60 MB) into ai/voices/.

Media-service (backend/services/media-service/)

- src/signaling/subtitles.ts — synthesizeSpeech takes target (default
  hi) and posts text plus target_lang to /synthesize.
- src/signaling/socket.ts — the audio-chunk handler passes the pair's
  target (payload.target, already validated) to synthesizeSpeech. The
  subtitle-audio broadcast is unchanged; the clip's language now matches
  the subtitle's target.
- README.md — the subtitle-audio row notes the voice follows the target
  language.

Frontend (frontend/)

- src/components/Video/Controls.tsx — the Ear button title reuses the
  existing subtitlePair lookup: it now reads "Hear the translated
  English voice" when the target is English, "Hear the translated Hindi
  voice" when it is Hindi. When the voice is on, it still reads "Hear
  the original audio".

## Tests (written, unrun)

- AI: 22 pytest tests (16 API + 6 models), up from 19. New: /synthesize
  with target_lang en succeeds (mocked WAV), target_lang fr is a 422,
  and a models test that synthesize_speech with language en asks
  get_piper_voice for en. The synthesize mocks were updated for the new
  signatures.
- Media-service: 12 Vitest tests, unchanged — synthesizeSpeech is not
  unit-tested (it fetches), no validation changed.
- Frontend: 36 Vitest tests, unchanged — a title string, no test asserts
  on it.

## Behaviour notes

- First hi-to-en synthesis downloads en_US-lessac-medium (about 60 MB)
  on the AI service, like the first hi-to-en translation downloaded its
  model. Each voice loads once and stays loaded.
- The voice is chosen by the subtitle's target, not by the listener:
  the speaking tab's pair decides the clip for the whole room, same as
  the subtitles themselves.
- If the English voice download fails mid-call, the subtitle still goes
  out — synthesis failure is caught in the media-service and never
  blocks the subtitle.

## Build note

This change was interrupted by the Mac going offline mid-task (19:51
IST). The AI core edits (models.py, main.py) were already in and the
media-service and frontend halves had finished; the .env.example,
README, and AI test updates landed after the Mac came back online.
