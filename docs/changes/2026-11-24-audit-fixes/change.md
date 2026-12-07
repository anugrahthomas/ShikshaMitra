# Audit fixes — all backend + frontend issues from the 24 Nov audit

A read-only audit of the whole project (gateway, all five services,
frontend) found 11 blockers, 19 bugs, 17 risks, and a list of nits.
Every one is fixed in this change, except R8 (documented, not gated —
see below) and the googleId/githubId unique constraint (index-only,
see below). Nothing was redesigned; each fix follows the audit's
stated fix.

## Blockers (all fixed)

- **BE-B1 invite emails never sent.** "invite" was missing from the
  email-service template allow-list, so every invite got 400 while the
  teacher saw success. Added to TEMPLATE_NAMES; the render call now
  passes `inviter` and `role` through.
- **BE-B2 student self-promotion.** PATCH /me accepted `role`, so any
  student could become a teacher on the next refresh. `role` is removed
  from profileSchema and PATCH /me. Role changes now go through a new
  teacher-only `PATCH /admin/users/:id/role` (self-change blocked);
  the Dashboard "Join meetings as" select is gone (read-only role text
  instead) and AdminUsersPage has a per-user role select.
- **BE-B3 rate-limit collapse.** The auth-service never set trust
  proxy, so every request looked like it came from the gateway and the
  20/15min strict limiter was one shared bucket. `app.set("trust
  proxy", 1)` is set, and the gateway now appends X-Forwarded-For on
  all proxied requests (api, media, socket.io, upgrade).
- **BE-B4 guest teacher.** The media-service took `role` from the
  client payload and dropped the JWT claims. Join now derives the role
  from the verified token only; guests and token-less joins are
  students; the client-supplied role is ignored.
- **BE-B5 owner-is-host false.** A student joining first stayed host,
  and `meetingId` was never compared to `roomId`. Join now requires
  `meetingId === roomId`, and when the owner joins the current host is
  demoted (to their account role) and the owner promoted, with a
  `role-changed` broadcast.
- **BE-B6 meeting lookup fails open.** 404 still means "unknown code,
  ad-hoc join is fine"; network errors, 5xx, and timeouts now refuse
  the join with "meetings-service unavailable". A meetings-service
  outage now blocks scheduled-meeting joins instead of silently
  admitting them — deliberate, see flow.md.
- **BE-B7 old recurring meetings vanish.** Expansion fast-forwards to
  the first occurrence >= `from` before collecting; the 200 cap now
  limits RETURNED occurrences, not iterations from index 0.
- **FE-B1 build failure.** `erasableSyntaxOnly` banned the `private`
  parameter properties in engine.ts and subtitles.ts. The modifiers
  are gone; constructors assign to declared fields. The tsconfig flag
  stays.
- **FE-B2 mute-all own state.** The `producer-paused` handler only
  looked up remote producers, so the muted peer's UI still showed mic
  on. It now checks the own audio producer first (pause and resume).
- **FE-B3 backup codes unreachable.** The 2FA ternary tested
  `twoFactorEnabled` first, and the verify refetch flipped it true
  before the codes could render. `backupCodes` is now tested first.
- **FE-B4 blank admin page.** /admin/users had no login redirect and
  fired both admin queries unauthenticated. It now redirects like the
  other pages and skips the queries until a teacher is loaded.

## Bugs (all fixed)

Auth: `touchRefreshToken` is called in /refresh; changing your phone
resets `phoneVerified` (PATCH /me and send-code); signup marks the
invite used only after `createUser` succeeds; the dev SMS provider
returns 503 in production and never logs the code body there; an empty
`EMAIL_SERVICE_API_KEY` logs a startup error and the example carries a
placeholder + warning; 2FA disable falls through to the code check
when the password is wrong, and /2fa/verify rejects when already
enabled; CSV import only skips line 0 when it looks like a header
(first field "name"); gateway .env.example gains MEETINGS_SERVICE_URL
+ TLS vars and https CORS_ORIGIN; change-password and revoke-others
return 400 when the refresh cookie is absent.

Meetings/media: listMeetings takes an optional `status` filter and
bounds the NEWEST 500 rows (desc, take, re-sort asc); PATCH passwords
accept only undefined / "" / >= 4 chars; PATCH/DELETE/duplicate now
require teacher; duplicate titles truncate to 113 + " (copy)";
`getOrCreateRoom` uses an in-flight promise map; `translated-voice`
checks room membership; scheduled meetings refuse joins before
`startAt`; media .env.example gains CHAT_UPLOAD_DIR +
MEETINGS_SERVICE_URL and https CORS_ORIGIN; media tests set a dummy
JWT_SECRET before importing config; root package.json gains `dev:ai`
(in `dev:all`) and `test:ai` (in `test:all`).

Frontend: chat badge renders only when closed with unread > 0 (icon
fixed); `getMeeting` provides the Meetings tag; `changePassword`
invalidates Sessions; a failed join disconnects the socket before
`joinFailed`; `User.createdAt` is `number`; setup2fa, setUserStatus,
and removeAvatar errors are surfaced; phone numbers are stripped of
spaces/dashes/parens before verification; dead `Video.tsx` deleted;
the OAuth callback awaits `/me` and shows a failure state; chat ids
gain a random suffix; meeting form inputs have maxLength 120/2000.

## Risks (all fixed except R8, documented)

- **R1** OAuth token travels in the URL fragment now
  (`/auth/callback#accessToken=...`), never in the query string;
  the callback reads `location.hash`.
- **R2** Google link-by-email/create refused unless
  `email_verified === true` (missing field counts as unverified).
- **R3** Refresh-token reuse detection: revoked token hashes are
  retained (new `RevokedRefreshToken` model); presenting one revokes
  the whole family and logs a warning.
- **R4** `image/svg+xml` avatars rejected.
- **R5** Dedicated `TOTP_ENCRYPTION_KEY` env var (non-rotatable
  without migration; legacy JWT_SECRET-derived key kept as fallback
  with a warning); backup codes are now `randomBytes(5)`
  (`xxxxx-xxxxx`).
- **R6** Send-code has a 60s per-user cooldown and 10/day per-user
  and per-number caps (in-memory).
- **R7** Gateway throws at startup if exactly one TLS var is set;
  the upgrade proxy only forwards `/socket.io/` paths.
- **R8 DOCUMENTED, NOT GATED.** `emailVerified` is still never
  enforced — gating now would lock users out while mail delivery is
  unreliable (BE-G5). The auth README documents that verification is
  currently cosmetic and that enforcement is a follow-up once mail is
  reliable; it also notes the signup-409 / login-OAuth account-existence
  leaks.
- **R9** Refresh-token replacement creates new rows before deleting
  old ones (deleted rows are recorded as revoked).
- **R10** Chat files are magic-byte sniffed against the declared MIME
  (manual sniff, no new dependency); mismatches are rejected.
- **R11** Chat-file download requires `?roomId=&socketId=` proof of
  room membership.
- **R12** Chat upload accepts an optional Bearer token; when present
  it is verified and the token's `sub` is the uploader (and the token's
  user must actually be a peer of the room). Guests keep the
  socketId-in-room check. The frontend sends the Bearer token when
  logged in.
- **R13** The startup sweep only deletes files older than process
  start that match the chat-file name pattern.
- **R14** Moderation hierarchy: a remover must outrank the target
  (host > co-host > teacher > student).
- **R15** Verify-password has an in-service limiter (10 attempts /
  15 min per IP+code).
- **R16** The client socket uses transports `["websocket",
  "polling"]` again.
- **R17** All `http://` fallbacks are now `https://` literals.

## Nits (all fixed)

Prisma indexes on the three token-hash fields + googleId/githubId
(`@unique` on googleId/githubId deliberately NOT added: explicit
`null`s for unlinked providers may violate a unique index in Mongo —
needs confirmation before anyone adds it); MulterError mapped by
`err.code`; dead `config.dataDir` removed; email-service JSON error
handler + startup provider validation (unknown provider throws,
incomplete SMTP logs an error); per-mount gateway rate limiters;
meeting-code alphabet corrected to 57 / 57^10; media README fence
closed + protocol tables updated; AI docstring updated; translated
text truncated to 1000 chars before /synthesize; `isValidChatFileSize`
called on the upload path; legacy `.xls`/`.ppt` MIMEs added; bearer
token parsing fixed; media JSON 404/error handler + clean shutdown
(`io.close()` + room cleanup); socket input guards + generic error
acks; instant meetings reject `endAt`/`recurrence`; PATCH rejects
moving `startAt` into the past; frontend tests are now typechecked by
`npm run build`; dead Controls buttons deleted; mute-all toast added
(transient notice, auto-clears in 4s); `@dnd-kit/react` removed;
unused `useRefreshMutation` + dead authSlice refresh matcher removed;
CallPage join effect depends on `meetingId`; MeetingLinkPage name
syncs when the user loads; AdminUsersPage paginates (20/page);
MeetingsPage counts tick every 60s instead of going stale.

## Tests added (all unrun — user must run them)

Auth-service: profile.test.ts rewritten (role stripped by schema),
twoFactor.test.ts extended (11-char backup codes), new
twoFactorKey.test.ts (dedicated-key round-trip),
phone.test.ts (5 tests: cooldown + daily caps). Email-service:
emailRoute.test.ts (4: invite with/without inviter, unknown template,
malformed JSON), emailConfig.test.ts (unknown provider throws).
Gateway: forwardedFor.test.ts (5), rateLimitPerMount.test.ts (1),
upgradeProxy.test.ts (2), tlsConfig.test.ts (2). Media:
subtitles.test.ts (env fix + 2 truncation tests),
chatFiles.test.ts (xls/ppt + content-sniff tests for all 20 MIMEs).
Meetings: recurrence.test.ts (+5 fast-forward tests),
validation.test.ts (instant + PATCH password), attemptLimiter.test.ts
(new). Frontend: phone.test.ts, oauth.test.ts (fragment parsing),
urls.test.ts (https fallbacks), callSlice/authSlice additions
(mute-all toast, createdAt number). No route-level tests for PATCH /me
role, OAuth redirects, refresh reuse, or the 503/429 paths — no
supertest harness exists in the auth-service; schema/unit level was
the feasible coverage.
