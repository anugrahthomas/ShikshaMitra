# Flow — Milestone 2: live translated subtitles (5 Nov 2026)

## The chunk journey (one 4-second window)

1. Speaker taps the captions button.
   Controls calls callActions.setSubtitles(true, "hi") -> engine
   setSubtitles() dispatches subtitlesChanged({ on: true }) and calls
   syncSubtitleCapture().

2. Capture starts.
   syncSubtitleCapture() checks: subtitles on, socket connected, local
   audio track live, mic producer unpaused. If all true, it creates a
   SubtitleCapture on a new audio-only MediaStream wrapping the same mic
   track the call already uses.

3. Recording + silence sampling.
   MediaRecorder records webm/opus in 4s slices. In parallel an
   AnalyserNode samples the mic level every 250ms and keeps the loudest
   RMS of the current window.

4. Chunk gate.
   When a 4s blob arrives, it is dropped if the window peak is below
   RMS 0.02 (silence) or the blob is empty. Otherwise the blob is
   emitted as audio-chunk { audio, source: "en", target: "hi" } over
   the existing Socket.IO connection.

5. Media-service intake.
   socket.ts audio-chunk handler: room membership -> chunk is a Buffer
   of 1 byte to 1 MB -> pair is en->hi -> room not already transcribing
   (else ack { ok: false, error: "busy" }). The room id is added to
   transcribingRooms.

6. AI service.
   transcribeChunk() POSTs the chunk as multipart audio/webm to
   AI_SERVICE_URL + /transcribe-translate (60s timeout). The AI service
   runs transcribe_translate_audio() under its processing lock:
   Whisper transcribes, the translator renders Hindi, empty transcripts
   skip translation. Response: original_text, translated_text,
   language, segments.

7. Broadcast.
   If the transcript is empty, the handler acks { ok: true, empty: true }
   and broadcasts nothing. Otherwise it emits subtitle to the whole
   room (including the speaker): socketId, name (from the room peer
   list — the peer carries the auth-service user id server-side when
   the speaker joined with a token), original, translated, language,
   segments, source, target, at. The room is removed from
   transcribingRooms in a finally block, so a failure never wedges the
   room. The handler acks { ok: true }.

8. Display.
   Each client's engine receives subtitle and, only if that client has
   subtitles on, dispatches subtitleReceived(). The slice appends it
   (list capped at 5, oldest dropped). SubtitleOverlay renders name,
   original, translated; after about 8s the motion animation completes
   and dispatches subtitleRemoved() for that id.

## State transitions

- Captions off -> on: subtitlesChanged(true), capture starts (if mic
  live). Subtitle list starts empty.
- Captions on -> off: subtitlesChanged(false), capture stops, subtitle
  list cleared immediately.
- Mic mute while on: toggleMic() calls syncSubtitleCapture(), which
  stops capture (producer paused). Unmute restarts it.
- Mic track ends / leave: leave() stops capture, clears the flag and
  the track reference; callEnded() resets the slice.
- Two speakers at once: the first chunk to reach the media-service
  wins the room lock; the second gets "busy" and is dropped by the
  server. The client does not retry that chunk — its next 4s chunk
  follows. The AI service lock serialises chunks from different rooms
  the same way.

## Timing (typical, CPU)

- Chunk window: 4s (SUBTITLE_CHUNK_MS).
- Silence sampling: every 250ms.
- Transcribe+translate: about 1-2s per chunk (Whisper tiny on CPU).
- Speaking to subtitle on screen: about 5-6s.
- Subtitle visible: about 8s, then fades.
- AI round-trip timeout: 60s (SUBTITLE_AI_TIMEOUT_MS).
