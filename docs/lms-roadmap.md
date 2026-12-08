# LMS + Live Classroom + AI Translation — roadmap

The full system: a multi-institution learning platform (Udemy-style
marketplace + Zoom-style classroom + live AI voice translation +
Moodle/Canvas academic management + enterprise SaaS billing), built on
top of the existing `last` project instead of replacing it.

## Where the project stands (24 Nov 2026)

Already working, in this repo:

- **Calls** — mediasoup SFU (one Router per room), React call UI, screen
  share, chat + file sharing, reactions, hand raise.
- **AI translation** — FastAPI AI service (Whisper Tiny + MarianMT +
  Piper): live subtitles en<->hi, translated voice broadcast per chunk,
  voice follows the language pair. M5 (Punjabi, detection, shared
  streams) is designed, not built, gated on the two-tab voice check.
- **Live Classroom foundation** — roles (host/co-host/teacher/student),
  host controls (mute all, remove, lock, end meeting), account role,
  meeting creation & scheduling (instant/scheduled/recurring, links,
  passwords, calendar, teacher-only management, owner-is-host).
- **Auth, Module 2 complete** — signup/login, email verification,
  password reset, Google/GitHub OAuth, 2FA (TOTP + backup codes),
  sessions & devices, suspension, invitations, CSV import, phone
  verification (Twilio interface). See
  `docs/changes/2026-11-24-auth-module-2/`.

## The one open decision: tenancy

**Deferred by the user (24 Nov 2026). Do not build tenancy yet.**
Two shapes are on the table:

1. **Infra per institution** — each institution gets its own deployed
   stack (own services + database), with one shared marketplace that
   lists courses from all of them. Strongest isolation, heaviest ops.
2. **One platform, tenant-scoped rows** — one deployment; every
   institution-owned record carries an institution id, enforced by
   middleware + row-level security (the Nexa ERP pattern already proven
   in this workspace). Cheaper to run, isolation by discipline.

Either way the marketplace is the shared surface. The decision gates
Module 1 and Module 3 (dynamic RBAC) and the database design below —
so nothing tenant-shaped gets built until the user picks.

## Module map (the 23 modules, in build order)

- **Module 2 — Auth & users: DONE** (this change).
- **Module 3 — Dynamic RBAC: next after tenancy.** Per-institution
  roles + permission matrix, enforced on backend and frontend;
  resource-level authorization (teachers see only assigned courses).
- **Module 4 — Academic management.** Sessions, departments, classes,
  batches, timetable, enrollment, promotion/graduation.
- **Module 5 — Course marketplace.** Courses, sections, lessons,
  progress, reviews, drip content, bundles, coupons, publishing
  workflow (Draft → Review → Approved → Published → Archived).
- **Module 6 — Live Classroom.** Waiting room, breakout rooms, polls,
  private chat, whiteboard, recording + cloud recording, attendance,
  quality analytics. (Scheduling + roles already exist.)
- **Module 7 — AI translation.** M5 first (Punjabi, detection, shared
  streams), then per-student language routing, usage tracking and cost
  monitoring, provider-independent interfaces.
- **Modules 8–10 — Exams, certificates, students.** Question bank,
  timed exams, auto/manual grading, assignments, certificates with QR
  verification, learning paths.
- **Modules 11–14 — Teachers, parents, fees, comms.** Staff
  management, parent portal (linked students only), fee structures and
  invoices, messaging/notifications.
- **Modules 15–17 — Analytics, Super Admin, institution dashboards.**
  Platform and institution analytics, plan management, feature flags,
  audit logs.
- **Modules 18–23 — Design, architecture, database, security, mobile
  readiness, production.** Hardening, tenant-isolation tests,
  deployment, monitoring.

## Phase plan (the brief's eight phases, mapped)

1. Foundation — tenancy decision, database design, RBAC, Super Admin.
2. Core LMS — academic management, students, teachers, courses,
   enrollment, progress.
3. Live Classroom — scheduling (done), waiting room, breakouts, polls,
   recording, attendance.
4. AI translation — M5, then per-student routing and usage tracking.
5. Assessments — exams, assignments, grading, certificates.
6. Financial — fees, payments, SaaS subscriptions, usage billing.
7. Analytics — reports, dashboards, export.
8. Production — security/performance/tenant-isolation testing,
   deployment, monitoring.

## Stack (as built, not aspirational)

- Frontend: Vite + React 19 + TypeScript + Tailwind v4 + Redux Toolkit.
- Backend: Node/Express + TypeScript microservices (gateway :3000,
  auth :4002, email :4003, media :4001, meetings :4005) + FastAPI AI
  service :4004. MongoDB via Prisma (auth/meetings); Postgres is the
  target for the LMS database design (Module 20) when tenancy lands.
- Realtime: mediasoup SFU + Socket.IO. AI: Whisper + MarianMT + Piper.
- Rules that stay: every change ships with change.md, working.md,
  flow.md, explain.md; every feature ships with tests in its service's
  tests/ directory (Vitest for TypeScript, pytest for the AI service);
  Mac changes arrive as files plus a runbook the user runs.
