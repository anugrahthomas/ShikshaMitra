# Milestone 4 — explained

## What Piper is

Piper is a small, fast, offline text-to-speech engine. A voice is a
single ONNX model file (about 60 MB for the Hindi medium voice) that turns
text into audio on an ordinary CPU — no GPU, no cloud call, no API key.
The piper-tts Python package bundles the espeak-ng phonemizer it needs,
so there is nothing else to install. One voice, one language: the Hindi
voice only speaks Hindi text well. That is why the media-service only ever
sends it the translated Hindi sentence, never the original English.

The default voice is hi_IN-pratham-medium, a male Hindi voice chosen as
the all-rounder of the three available Hindi voices. The other two are
hi_IN-priyamvada-medium (female) and hi_IN-rohan-medium (male); switch
with the PIPER_VOICE env var on the AI service. All three are medium
quality, which in Piper terms means 22050 Hz audio — good enough for a
call, small enough to download fast.

## Why synthesize once and broadcast

The alternative was per-listener synthesis: every listener asks the AI
service to speak the same Hindi sentence for themselves. That repeats
identical work once per listener, queues every listener behind the same
CPU lock (so the last listener waits longest), and makes every device
reach the AI service directly — one more address to get right on a LAN.

Synthesize-once pays for one synthesis per chunk no matter how many
people are in the room, and the clip travels on the Socket.IO connection
the call already uses. The only cost is synthesizing when nobody wants
audio — closed by the opt-in gate, which skips synthesis unless at least
one peer has the toggle on.

## What the toggle really means

Original versus translated is a listening choice, not a speaking choice.
The speaker's mic, capture, and subtitles are untouched by the toggle —
subtitles are gated by the captions button, audio by the Ear button, and
the two are independent. You can have subtitles without voice, voice
without subtitles (the clip still plays, since playback only checks the
Ear toggle), both, or neither.

Ducking is the part that makes the toggle feel like a switch rather than
an echo. Without it, a listener would hear the original English live and
then the Hindi again 6 seconds later, talking over the next sentence.
With ducking, while a Hindi clip plays, the live peer audio is muted, so
the listener hears one voice at a time. The tradeoff: ducking mutes every
peer, not just the one being translated. If two people are talking and
one of them is being subtitled, the other is ducked too for the length of
the clip. For a two-person call that is invisible; for a group call it is
the known v1 rough edge.

## Why the clip is late, and why that is fine

The pipeline is chunked by design: 4 seconds of speech, then transcribe
(1-2s), translate, then synthesize (under 1s). The Hindi voice is always
about 6-7 seconds behind the speaker. That is not a bug to fix in M4 —
removing the delay needs streaming transcription and streaming synthesis,
which is Milestone 6 territory (SeamlessM4T, continuous RTP). For now the
subtitle is the fast channel and the voice is the slow one, and the delay
is the same shape as live TV subtitles with a voiceover.

## Why synthesis shares the transcription lock

The AI service runs everything on CPU under one lock: one chunk's
transcribe, translate and synthesize run start to finish before the next
chunk begins. That keeps the Mac's CPU from thrashing between two
Whisper runs and a Piper run, and it keeps clips in the order the
sentences were spoken. The price is serialization across rooms: a busy
room delays a quiet one. With 4-second chunks and sub-second synthesis,
the wait is small, and the media-service already drops overlapping chunks
per room (busy), so the queue stays short.

## What is not in this milestone

Per-speaker voices would need a voice per participant and a way to pick
one — the pipeline only knows a name, not a voice. Other languages need
other models and the M5 language detection to choose them. And none of
this is stored: there is no recording, no transcript history, no clip
cache. A clip exists for the seconds it takes to play, then it is gone.
