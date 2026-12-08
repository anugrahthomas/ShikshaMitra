# Live Classroom Module 6 — flow

## Waiting room

  join-room (scheduled meeting, or locked ad-hoc room)
    | first peer and meeting owner bypass waiting entirely
    v
  Server parks the socket: ack { waiting: true }, no media
    | moderators get waiting-updated; the waiter sees the waiting screen
    v
  Host/co-host: admit-waiting { socketId }
    | server completes the join from the saved payload
    | -> admitted event (full join ack) + peer-joined to the room
    v
  Normal call. Deny instead: not-admitted -> disconnect after 100 ms.
  A waiting socket calling any other handler gets "not admitted yet"
  from one socket.use choke point.

## Private chat

  Peer A: private-message { toSocketId: B, text }
    | server checks both sockets are peers of the same room
    v
  Relay to B + echo to A (same private-message event, both sides render
  from one path). Either side failing the check gets an ack error.
  Threads live in callSlice, keyed by the other peer's socketId.

## Polls

  Moderator: create-poll { question, options[2-5], anonymous? }
    | server stores the poll on the Room, broadcasts poll-created
    v
  Peer: vote-poll { pollId, optionIndex } (exactly once; second vote errors)
    | server tallies, broadcasts poll-updated (live counts)
    v
  Moderator: close-poll { pollId } -> poll-closed (final tallies stay)
  Anonymous polls broadcast counts only; non-anonymous include voter names.
  New joiners get all polls in the join ack.

## Breakout rooms

  Host: create-breakouts { count 1-8, assignments? }
    | no assignments -> auto-split current peers evenly (host stays)
    v
  Server creates one Room per breakout (id mainId:b1, :b2, ...), stores
  the session on the main Room, emits breakout-created + breakout-moved
    | moved peers leave the main room (peer-left) and re-join the
    | breakout room id through the normal join path (fresh engine)
    v
  Host: move-to-breakout / broadcast-breakouts (chat message into every
  breakout) / recall-breakouts (session cleared, everyone re-joins main)
  Main-room close or end-meeting ends all breakouts.

## Whiteboard

  Peer draws -> pointer-up sends one whiteboard-stroke { points, color, width }
    | server validates, stores (cap 500, oldest dropped), broadcasts
    | to the room including the sender; the draft is drawn locally first
    v
  Moderator: whiteboard-clear -> server clears, broadcasts whiteboard-cleared
  New joiners get the strokes in the join ack.

## Recording

  Host: start-recording
    | server checks ffmpeg exists (else ack "recording unavailable:
    | ffmpeg is not installed"), creates one PlainTransport + consumer
    | per live producer, pipes RTP to ffmpeg -> single mixed mp4
    v
  recording-started broadcast -> red REC badge on every tab
    |
  Host: stop-recording -> ffmpeg stops, file finalized, registry entry
    | created; cloud upload runs as a separate step (local stays if
    | S3 is unconfigured or the upload fails)
    v
  Meetings page -> Recordings per meeting -> Download (Bearer-gated:
  the requester must have been in the room).
  Room close while recording finalizes best-effort.

## Attendance

  addPeer -> row { name, userId?, joinedAt }
  removePeer -> leftAt + durationMs; a rejoin is a second row
    |
  Last peer leaves: build report -> snapshot (15 min, media-service)
    | -> POST meetings-service /:code/attendance (x-internal-api-key)
    v
  Meetings page -> Attendance per meeting (teacher-only) -> list + CSV
  Ad-hoc rooms: meeting-over screen -> Download attendance (CSV)
  from the snapshot. qualitySummary rides along untouched when present.

## Quality analytics

  In a call, every 5s the engine samples producer/transport/consumer
  getStats (skipped while the tab is hidden; first tick is baseline-only)
    | bitrate from byte deltas, loss %, jitter, RTT (own row only)
    v
  Latest sample per peer in callSlice -> StatsPanel (own row first)
    |
  On leave (and before end-meeting): client sends quality-report with
  its per-peer averages
    | server validates, stores one view per sender, merges at close
    | (own outbound view wins over observers' inbound views)
    v
  Merged summary written into the room's attendance record as
  qualitySummary -> persisted with the attendance report.
