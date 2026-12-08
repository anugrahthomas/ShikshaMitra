# @last/gateway

API gateway in front of the backend microservices. Express + TypeScript.

## What it does

- **Logging** — morgan HTTP access logs piped into winston (`http` level).
- **CORS** — restricted to `CORS_ORIGIN`.
- **Rate limiting** — `rate-limit-flexible`, Redis-backed via ioredis
  (`RATE_LIMIT_POINTS` per `RATE_LIMIT_DURATION` seconds, per IP).
  If Redis is unreachable it falls back to an in-memory limiter and logs a warning.
- **Proxies the media-service**
  - HTTP: `/api/media/*` → `{MEDIA_SERVICE_URL}/*` via express-http-proxy
    (e.g. `GET /api/media/health` → media-service `/health`).
    Upstream failures return `502 { error: "media-service unavailable" }`.
  - Socket.IO signaling: the websocket `Upgrade` handshake never reaches
    Express middleware, so it is proxied at the TCP level straight to the
    media-service. The frontend points `VITE_MEDIA_URL` at the gateway and
    everything — signaling included — goes through one port.

## Routes

| Method | Path           | Description                                   |
| ------ | -------------- | --------------------------------------------- |
| GET    | `/health`      | gateway health                                |
| *      | `/api/media/*` | proxied to media-service (rate limited)       |
| *      | `/socket.io/*` | Socket.IO polling transport, proxied as-is    |
| UPGRADE| `/socket.io/*` | websocket handshake, TCP-proxied (signaling)  |
| *      | `/api/auth/*`  | proxied to auth-service (rate limited)        |
| *      | `/api/email/*` | proxied to email-service (rate limited)       |

CORS allows credentials so the auth-service refresh cookie flows through.

## Run

```bash
cp .env.example .env
npm install
npm run dev   # :3000
```

Requires the media-service on `:4001`. Redis is optional (see above).

## Env

| Var                   | Default                 |
| --------------------- | ----------------------- |
| `PORT`                | `3000`                  |
| `CORS_ORIGIN`         | `http://localhost:5173` |
| `MEDIA_SERVICE_URL`   | `http://localhost:4001` |
| `REDIS_URL`           | `redis://localhost:6379`|
| `RATE_LIMIT_POINTS`   | `120`                   |
| `RATE_LIMIT_DURATION` | `60`                    |
| `LOG_LEVEL`           | `info`                  |
| `TLS_KEY_PATH`        | (unset = plain HTTP)    |
| `TLS_CERT_PATH`       | (unset = plain HTTP)    |

Set `TLS_KEY_PATH`/`TLS_CERT_PATH` (e.g. to the frontend's `certs/`) when the
frontend is served over HTTPS — otherwise browsers block the gateway's API
and websocket calls as mixed content. The Socket.IO upgrade proxy works
unchanged: TLS terminates at the gateway before the handshake is forwarded.

## LAN testing (second device on the same Wi-Fi)

```bash
IP=$(ipconfig getifaddr en0); echo "Mac LAN IP: $IP"
```

0. Trusted certs (one-time — kills every cert warning on every device):
   ```bash
   brew install mkcert
   mkcert -install            # trusts the local CA on the Mac
   cd ../../frontend
   mkcert -cert-file certs/cert.pem -key-file certs/key.pem "$IP" localhost 127.0.0.1
   ```
   Then install the CA on the phone **once**: copy `$(mkcert -CAROOT)/rootCA.pem`
   to the phone → Android: Settings → Security → Install CA certificate;
   iOS: open the file (installs a profile) → Settings → General → About →
   Certificate Trust Settings → enable full trust. After this, no warning
   clicks on `:5173` or `:3000`, on any browser.

1. Media-service `.env`: `MEDIASOUP_ANNOUNCED_IP=<IP>` (browsers must be given
   a reachable address in ICE candidates; `127.0.0.1` only works on the Mac
   itself). Restart the service.
2. Gateway `.env`: `CORS_ORIGIN=https://<IP>:5173` plus the `TLS_*` paths
   above. Restart.
3. Frontend `.env`: `VITE_MEDIA_URL=https://<IP>:3000` and
   `VITE_API_URL=https://<IP>:3000` (a phone resolving `localhost` reaches
   itself, not the Mac). Restart `npm run dev`.
4. On the phone open `https://<IP>:5173` and accept the self-signed cert
   warning; also visit `https://<IP>:3000/health` once and accept it there
   (API/websocket calls fail silently otherwise).
5. macOS Firewall may block incoming connections — allow Node or disable it
   while testing. UDP `40000–49999` carries the media.
