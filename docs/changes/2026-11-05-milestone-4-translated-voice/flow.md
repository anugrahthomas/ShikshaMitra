# Milestone 4 — flow

## The full path of one spoken sentence

Tab A (speaker, captions on) records a 4s mic chunk (MediaRecorder,
webm/opus) and sends it to the media-service on :4001 as an audio-chunk
event.

The media-service holds the room lock (one chunk per room at a time) and
posts the chunk to the AI service :4004 at POST /transcribe-translate.
Whisper tiny transcribes it to English text, then opus-mt-en-hi translates
it to Hindi text.

The media-service then broadcasts a subtitle event to the room, with id,
socketId, name, original, translated, language, segments, source en,
target hi, and at. Tab A and Tab B show it, each only if captions are on.

Then, only if at least one peer in the room has translated voice on
(the translatedVoiceWants map), the media-service posts the Hindi text to
the AI service at POST /synthesize. The Piper voice speaks the Hindi text
and returns WAV bytes. The media-service broadcasts a subtitle-audio event
to the room, with id, socketId, name, audio (the WAV bytes), and at — the
same id as the subtitle, so a clip is always linked to its subtitle.

Tab B (Ear on) queues the clip and plays it when the previous clip
finishes; peer audio ducks while it plays. Tab A (Ear off) ignores the
event entirely. The listener hears the Hindi sentence about 1s after the
subtitle.

## The opt-in gate

When Tab B taps Ear, engine.setTranslatedVoice(true) runs: Redux sets
translatedVoiceOn to true, and the client emits a translated-voice event
with on true to the media-service. The media-service stores socket.id
mapped to true in translatedVoiceWants. The flag is validated (on must be
a boolean) and cleared on leave and disconnect.

In the audio-chunk handler, after the subtitle is broadcast, the
media-service checks roomWantsTranslatedAudio with the room's peer socket
ids. If any peer wants clips, it synthesizes once and broadcasts
subtitle-audio. Otherwise it skips synthesis entirely.

The gate is checked per chunk, so toggling Ear mid-call takes effect on
the next chunk. Turning Ear off also clears the local clip queue, so no
stale clip plays after you opt out.

## Playback on the listener

When a subtitle-audio event arrives and translatedVoiceOn is false, the
engine drops it. When it is true, the engine pushes the audio bytes onto
audioQueue, capped at 3 with the oldest dropped, and calls
playNextTranslatedClip.

playNextTranslatedClip does nothing while a clip is already playing — the
current clip's onended handler starts the next one. Otherwise it creates
an Audio element from an object URL of the WAV blob, sets playingTranslated
to true (peer audio ducks), and on ended, error, or a play() rejection it
revokes the object URL, sets playingTranslated to false, and plays the next
queued clip.

leave() stops the current clip, clears the queue, and resets the flags.

## Timing

At 0s the speaker talks while a 4s chunk is recorded. At 4-6s the chunk is
transcribed and translated and the subtitle is broadcast. At 5-7s synthesis
(under 1s) finishes, subtitle-audio is broadcast, and the clip plays.

The subtitle is never held back for the audio: it goes out first, and
synthesis happens after. If synthesis fails, the subtitle stands alone
and the room never notices — the failure is only in the media-service log
(subtitle audio failed).

## What the lock serializes

The AI service has one shared processing lock. Transcribe, translate and
synthesize all run under it, in that order, for one chunk at a time across
all rooms. Two speakers in two rooms cannot synthesize at once; the second
waits. That keeps CPU use flat and the audio in order, at the cost of a
little extra delay when rooms overlap. The media-service's per-room lock
(transcribingRooms) is separate: it stops a second chunk from the same room
starting while the first is still in flight (the client gets busy and sends
the next chunk instead).
