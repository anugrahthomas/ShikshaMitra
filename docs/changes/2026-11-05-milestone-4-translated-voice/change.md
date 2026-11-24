# Milestone 4 — translated voice (Piper Hindi TTS)

## What changed

Live subtitles (Milestone 2) now have a voice. When someone speaks English
in a call, every listener who wants it hears the Hindi translation spoken
out loud, a few seconds after the subtitle appears.

The user picked the shape: synthesize once, broadcast the clip. The
media-service synthesizes each translated sentence exactly once and sends the
audio to the whole room — it does not ask every listener to synthesize it
themselves. One synthesis per chunk no matter how many people are in the
room, one audio path (the Socket.IO connection the call already uses), and
nothing new for a listener's device to reach.

## The toggle

The Ear button in Controls was an unwired decoration; it is now the
translated-voice toggle. Off (default) means the original call audio only.
On means Hindi clips play when they arrive, and the live peer audio ducks
(mutes) while a clip is playing, then comes back. The toggle is per-listener:
you hear Hindi, the other person hears the original, or both hear Hindi —
each client decides for itself.

Synthesis is also gated on the toggle at the server: the media-service only
calls the AI service when at least one peer in the room has translated voice
on. Nobody wants audio, nobody pays for synthesis.

## Files

AI service (ai/)

- service/models.py — Piper Hindi voice, loaded lazily like Whisper and the
  translator. get_piper_voice downloads the voice model (about 60 MB) into
  ai/voices/ on first use via python -m piper.download_voices.
  synthesize_speech(text) returns WAV bytes (16-bit mono, 22050 Hz) and runs
  under the shared processing lock, so synthesis never overlaps another
  chunk's transcription. Voice is PIPER_VOICE (default hi_IN-pratham-medium;
  alternatives hi_IN-priyamvada-medium, hi_IN-rohan-medium).
- service/main.py — new POST /synthesize (text, 1 to 1000 chars) returning
  audio/wav. /health now reports piper_model and piper_loaded.
- requirements.txt — piper-tts 1.8 or newer. Version 1.8+ ships its own
  espeak-ng phonemizer, so no system package is needed; if synthesis ever
  fails with a phonemizer error, brew install espeak-ng and retry.
- .env.example — PIPER_VOICE.
- README.md — /synthesize in the endpoints table, first-run downloads,
  /health fields, curl example.

Media-service (backend/services/media-service/)

- src/signaling/subtitles.ts — synthesizeSpeech(text) posts the Hindi text
  to the AI service (30s timeout) and returns raw WAV bytes;
  roomWantsTranslatedAudio(peerSocketIds, wants) is the opt-in check.
- src/signaling/socket.ts — new translated-voice event with an on flag
  (boolean validated, per-socket flag in translatedVoiceWants, cleared on
  leave). The audio-chunk handler now gives every subtitle a
  server-generated id (randomUUID) and, after broadcasting the subtitle,
  synthesizes the Hindi text once and broadcasts subtitle-audio with the
  id, socketId, name, audio and at — same id, so a clip is always linked to
  its subtitle. Synthesis failure is caught and logged; the subtitle is
  already out and the ack still succeeds.
- src/signaling/validation.ts — isValidBooleanFlag.
- README.md — protocol tables updated; the stale node:test via tsx test
  note corrected to Vitest.

Frontend (frontend/)

- src/call/protocol.ts — SubtitleIn gained the server-generated id; new
  SubtitleAudioIn (id, socketId, name, audio as ArrayBuffer, at).
- src/store/callSlice.ts — translatedVoiceOn and playingTranslated state,
  translatedVoiceChanged / translatedAudioPlaying actions.
- src/call/engine.ts — setTranslatedVoice(on) reports the choice to the
  media-service and clears the clip queue when turned off; subtitle-audio
  handler queues clips (capped at 3, oldest dropped); playNextTranslatedClip
  plays them one at a time in arrival order through an HTMLAudioElement,
  dispatching translatedAudioPlaying so the UI knows when a clip is
  sounding. leave() stops any playing clip and clears the queue.
- src/components/Video/Controls.tsx — the Ear button toggles translated
  voice (sky-blue when on).
- src/pages/CallPage.tsx — peer audio elements mute while translatedVoiceOn
  and playingTranslated (ducking); Controls wired to the new state.

## Tests (written, unrun)

- AI: 4 new (3 API — synthesize returns WAV with audio/wav, empty text
  422, overlong text 422; 1 models — synthesize_speech returns RIFF bytes
  via a fake voice). AI suite is now 15 pytest tests.
- Media-service: 5 new (1 validation — boolean flag; 4 subtitle helper —
  the opt-in check). Media suite is now 12 Vitest tests.
- Frontend: 2 new (callSlice toggle + playing flag). Frontend suite is now
  34 Vitest tests.

## Behaviour notes

- The Hindi clip arrives about 1s after its subtitle (synthesis of a short
  sentence is well under a second), so about 6-7s after the words were
  spoken. Subtitles still appear first; audio never delays them.
- If the AI service is down or synthesis fails, subtitles keep working and
  the call is unaffected — the clip is simply skipped.
- Ducking mutes all peer audio while a clip plays, not just the speaker's:
  anyone speaking Hindi already, or with subtitles off, is also ducked for
  the length of the clip. That is the v1 tradeoff of a room-wide duck.
- Clips are not stored. A late joiner hears nothing past.

## Deliberately not done

- No per-speaker voice, no voice choice in the UI (one Hindi voice for the
  room, PIPER_VOICE on the server).
- No gateway /api/ai proxy; the browser never calls the AI service.
- No hi->en or pa->en synthesis (Milestone 5).
- No continuous translated RTP stream (Milestone 6).
