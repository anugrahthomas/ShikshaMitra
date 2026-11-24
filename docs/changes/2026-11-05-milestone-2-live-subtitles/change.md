# Change — Milestone 2: live translated subtitles (5 Nov 2026)

## Decision that shaped this change

The user chose to pull Milestone 3's live mic capture into Milestone 2
instead of the as-designed on-demand clips. So M2 is now: live mic
capture, chunks to the media-service, transcribe+translate in the AI
service, translated subtitles broadcast to the room — plus the language
selector and subtitle overlay from the original M2 scope.

That folds most of Milestone 3 into Milestone 2. M3's four items all land
here: capture the local mic separately, send audio frames to Node.js,
associate audio with authenticated participants, process one speaker at a
time. What is left of M3 is nothing structural — the next milestone is M4
(Piper Hindi voice). See explain.md.

## What changed

### AI service (ai/)

- service/models.py: new transcribe_translate_audio() runs transcribe
  then translate under a single processing lock, so only one speaker's
  chunk is processed at a time. Empty transcripts skip translation.
- service/main.py: POST /transcribe-translate now calls the combined
  function. Same request, same response shape. The upload-saving step
  was extracted into _write_temp_upload() and reused by /transcribe.
- tests/test_api.py: mocks updated for the combined function.
- tests/test_models.py (new): 2 tests for the combined function.

### Media-service (backend/services/media-service/)

- src/config.ts: new AI_SERVICE_URL (default http://localhost:4004).
- .env.example: AI_SERVICE_URL documented.
- src/signaling/subtitles.ts (new): transcribeChunk() posts a chunk as
  audio/webm multipart to the AI service (60s timeout) and returns the
  transcribe+translate result.
- src/signaling/socket.ts: new audio-chunk handler. Validates room
  membership, chunk size (1 byte to 1 MB), and the en->hi pair; rejects
  with "busy" while another chunk is in flight for the room; forwards to
  the AI service; broadcasts subtitle to the room; acks empty:true when
  the transcript is empty. Protocol comment block updated.
- src/signaling/validation.ts: isValidAudioChunk(),
  isSupportedSubtitlePair(), SUBTITLE_CHUNK_MAX_BYTES.
- tests/validation.test.ts: 3 new tests (7 total).
- README.md: audio-chunk and subtitle rows added to the protocol tables.

### Frontend (frontend/)

- src/call/subtitles.ts (new): SubtitleCapture — MediaRecorder on the
  local mic track, 4s chunks, AnalyserNode silence gate (RMS 0.02), and
  the pure rmsLevel() helper.
- src/call/engine.ts: setSubtitles()/syncSubtitleCapture(), subtitle
  socket handler (gated on subtitlesOn), capture start/stop tied to
  join, mic toggle, and leave. Chunks are emitted as audio-chunk with
  the target language.
- src/store/callSlice.ts: SubtitleState, subtitles list (capped at 5),
  subtitlesOn, subtitleTarget, subtitleReceived / subtitleRemoved /
  subtitlesChanged.
- src/call/protocol.ts: SUBTITLE_PAIRS (en->hi only), SubtitleIn,
  SubtitleSegment.
- src/components/Video/SubtitleOverlay.tsx (new): centred overlay above
  the Controls bar; speaker name, original English above, Hindi below;
  each subtitle fades out after about 8s and removes itself.
- src/components/Video/Controls.tsx: the Captions button was a dead
  local toggle; it now drives real subtitle state, with the language
  selector beside it (visible only while subtitles are on).
- src/pages/CallPage.tsx: renders SubtitleOverlay, wires the new
  Controls props.
- tests/callSlice.test.ts: 4 new subtitle tests.
- tests/subtitles.test.ts (new): 5 rmsLevel tests.

## Test counts (as written, not run)

- Media-service: 7 tests (was 4).
- Frontend: 32 tests (was 23).
- AI service: 11 tests (was 9).

Run: npm test in each service, python -m pytest in ai/.

## Deliberately not done

- No gateway /api/ai proxy (the browser never calls the AI service
  directly; the media-service does, server-side).
- No mediasoup plain-transport audio piping and no ffmpeg (the M3
  transport is Socket.IO binary chunks; continuous RTP translation is
  M6's job).
- No queue for busy chunks (the client sends the next 4s chunk instead).
- No per-listener sharing: subtitles flow only while the speaker has
  them on, and each listener chooses whether to display them (M5).
- No language detection, no hi->en or pa->en (M5).

## Verification status

Nothing was run on the Mac by the assistant: no test suite, no build,
no service start. Files were written and read back. End-to-end proof
needs the user run (see working.md). M1's own pre-flight (health,
translate, smoke test) still has no reported result — M2 cannot be
proven end to end until the AI service runs with real models.
