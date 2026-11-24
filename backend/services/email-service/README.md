# @last/email-service

Transactional email microservice for the `last` backend. Renders templated
or custom emails and sends them through a provider failover chain.

## Provider failover order

1. `smtp-primary` (nodemailer SMTP)
2. `smtp-fallback` (nodemailer SMTP — only if `SMTP_FALLBACK_HOST` is set)
3. `email-api` (Resend or SendGrid via HTTPS `fetch` — only if provider + key + from are set)

Each send tries the providers in order; a provider failure is logged and the
next one is tried. Active providers are logged at startup. No native modules
— nodemailer is pure JS, so `npm install` works with install scripts blocked.

## API

All `/api/email/send` requests need the `x-api-key` header equal to
`EMAIL_SERVICE_API_KEY`, otherwise `401 { error: "unauthorized" }`.
The send route is rate-limited per IP (Redis-backed, in-memory fallback).

### POST /api/email/send

Body:

```json
{
  "to": "user@example.com",
  "template": "verify-email",
  "data": { "name": "Ada", "link": "https://app.example.com/verify?token=abc" }
}
```

- `to`: string or string[] (required, non-empty)
- `template`: one of `verify-email`, `welcome`, `password-reset`, `password-changed`
  — when present, subject/text/html are rendered from the template registry
  using `data` (`name`, `link`)
- without `template`: `subject` plus `text` and/or `html` are required

Responses:

- `200 { ok: true, provider: "smtp-primary" | "smtp-fallback" | "email-api", messageId? }`
- `400 { error }` — bad body (empty `to`, unknown template, missing subject/text/html)
- `401 { error: "unauthorized" }` — missing/wrong `x-api-key`
- `429 { error: "too many requests" }` — rate limited
- `502 { error: "all email providers failed" }` — every provider failed

```bash
# template email
curl -X POST http://localhost:4003/api/email/send \
  -H "Content-Type: application/json" \
  -H "x-api-key: $EMAIL_SERVICE_API_KEY" \
  -d '{"to":"user@example.com","template":"verify-email","data":{"name":"Ada","link":"https://app.example.com/verify?token=abc"}}'

# custom email
curl -X POST http://localhost:4003/api/email/send \
  -H "Content-Type: application/json" \
  -H "x-api-key: $EMAIL_SERVICE_API_KEY" \
  -d '{"to":["a@example.com","b@example.com"],"subject":"Hello","text":"Hi there"}'
```

### GET /api/email/health

No API key needed. Never exposes secrets.

```bash
curl http://localhost:4003/api/email/health
# { "ok": true, "service": "email-service",
#   "providers": { "smtpPrimary": true, "smtpFallback": false, "api": null } }
```

## Templates

`src/templates.ts` — each template renders a subject, a plain-text body and an
inline-styled HTML body:

| template          | subject                     | notes                                   |
| ----------------- | --------------------------- | --------------------------------------- |
| `verify-email`    | Verify your email address   | CTA link, expires in 24 hours           |
| `welcome`         | Welcome to Last!            | greets by name                          |
| `password-reset`  | Reset your password         | CTA link, expires in 1 hour, ignore-note|
| `password-changed`| Your password was changed   | security notice                         |

## Run

```bash
cp .env.example .env   # then set EMAIL_SERVICE_API_KEY + at least one provider
npm install
npm run dev            # :4003 (tsx watch)
```

Healthy startup logs the active providers, e.g.
`email provider active: smtp-primary`. The service exits at startup if
`EMAIL_SERVICE_API_KEY` is missing.

## Env

| Var                    | Default                  | Notes                                      |
| ---------------------- | ------------------------ | ------------------------------------------ |
| `PORT`                 | `4003`                   |                                            |
| `EMAIL_SERVICE_API_KEY`| — (required)             | shared secret, sent as `x-api-key`         |
| `SMTP_PRIMARY_HOST`    | —                        | primary SMTP active only when set          |
| `SMTP_PRIMARY_PORT`    | `587`                    |                                            |
| `SMTP_PRIMARY_USER`    | —                        | Gmail: address + App Password (not the login password) |
| `SMTP_PRIMARY_PASS`    | —                        |                                            |
| `SMTP_PRIMARY_SECURE`  | `false`                  | `true` for port 465                        |
| `SMTP_PRIMARY_FROM_EMAIL` / `_FROM_NAME` | —           | sender identity                            |
| `SMTP_FALLBACK_*`      | —                        | same shape; active only when HOST set       |
| `EMAIL_API_PROVIDER`   | — (`""` disables)       | `resend` or `sendgrid`                     |
| `EMAIL_API_KEY`        | —                        | provider API key                           |
| `EMAIL_API_FROM`       | —                        | sender address for the API provider        |
| `REDIS_URL`            | `redis://localhost:6379` | optional — in-memory fallback if down      |
| `RATE_LIMIT_POINTS`    | `120`                    | per IP per window (send route)             |
| `RATE_LIMIT_DURATION`  | `60`                     | window in seconds                          |
| `LOG_LEVEL`            | `info`                   |                                            |
