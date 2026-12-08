# Explain — why the Milestone 1 AI service is built this way

## The goal

This is the first step of the real-time translation plan — and the
first AI code in the project at all. It also connects to the original
long-term vision (vernacular pedagogy / real-time translation for
mother-tongue education) that the BhashaSetu demo was reverted from.
Milestone 1 deliberately proves the two hard pieces in isolation —
speech-to-text and translation — before any call plumbing touches them.
If transcription or translation is bad here, no amount of Socket.IO or
mediasoup work in Milestones 2–3 can save it.

## Why OpenAI Whisper, tiny model

The milestone says "Install Whisper Tiny", and tiny is the right
first model: ~75 MB, runs on CPU in near-real-time for short clips,
and is good enough to judge the pipeline end to end. Larger models
(base/small/medium) are a one-line `WHISPER_MODEL` change once the
flow is proven — paying their download and CPU cost before the flow
works would only slow down testing. (A later swap to faster-whisper /
CTranslate2 is possible for the same reason, but it is not needed to
prove Milestone 1.)

## Why Helsinki-NLP/opus-mt-en-hi for translation

It is a local, no-API-key, no-network-at-runtime model — the service
keeps working offline once downloaded, and there is no per-request
cost or external account to manage. The alternatives were worse for
this stage: cloud APIs need keys and billing, and unofficial wrappers
like googletrans break without warning. The cost is a ~300 MB download
and CPU inference, which is acceptable for a test service. Milestone 6
replaces this layer with SeamlessM4T when multilingual quality matters.

## Why lazy model loading

Loading both models at startup would make `uvicorn` hang for minutes
on first run with no feedback, and a user would reasonably conclude
the server was broken. Lazy loading keeps startup instant, `/health`
answers immediately, and the logs narrate the download when the first
real request arrives. The locks make the first concurrent requests safe
(double-checked locking, one loader per model).

## Why CPU, not MPS

The MacBook Air is Apple Silicon, so MPS looks tempting, but Whisper
with fp16 and parts of the transformers stack are unreliable on MPS,
and the failure modes are confusing (silent wrong output, crashes).
CPU is slower but deterministic for short clips, and the milestone is
about proving the flow, not speed. GPU inference is explicitly
Milestone 6's job, on a GPU server.

## Why a separate service on :4004

It follows the project's microservice shape (gateway 3000, media 4001,
auth 4002, email 4003, AI 4004): Python + torch do not belong inside
the Node services, and a crash or slow model load in the AI service
must never take down calls or auth. The gateway proxy (`/api/ai/*`)
and the React integration are Milestone 2 — kept out of Milestone 1 so
this service can be tested on its own with curl first.

## Why `/transcribe-translate` exists alongside the two single steps

The single endpoints exist so each piece can be tested alone (is the
transcript wrong, or the translation?). The combined endpoint exists
because the live call flow in Milestone 2 needs exactly one call per
audio chunk — audio in, both texts out — and its shape (original +
translated + timestamped segments) is the contract Milestone 2 will
build subtitles on.

## What was not done, and why

- No Socket.IO, no mediasoup audio capture: Milestones 2–3. Streaming
microphone frames needs chunking, voice-activity detection, and
speaker association — building it before the models are proven would
mix two unknowns.
- No auth on the service: it is a local dev service; auth (shared API
key like the email-service, or JWT) belongs with the gateway proxy in
Milestone 2.
- No other languages: en → hi only, by the milestone's own scope.
Hi → en and pa → en are Milestone 5, with language detection.
- No Piper TTS: Milestone 4, after text translation is proven.
