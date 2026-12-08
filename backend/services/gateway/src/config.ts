import "dotenv/config";

function num(name: string, fallback: number): number {
  const v = Number(process.env[name]);
  return Number.isFinite(v) && v > 0 ? v : fallback;
}

/**
 * Half-configured TLS must fail loudly at startup: with exactly one of
 * the pair set, the gateway would silently serve plain HTTP.
 */
export function validateTlsConfig(keyPath: string, certPath: string): void {
  if ((keyPath === "") !== (certPath === "")) {
    throw new Error(
      "[gateway] TLS misconfigured: set both TLS_KEY_PATH and TLS_CERT_PATH, or neither (exactly one is set)",
    );
  }
}

const tlsKeyPath = process.env.TLS_KEY_PATH ?? "";
const tlsCertPath = process.env.TLS_CERT_PATH ?? "";
validateTlsConfig(tlsKeyPath, tlsCertPath);

export const config = {
  port: num("PORT", 3000),
  corsOrigin: process.env.CORS_ORIGIN ?? "http://localhost:5173",
  mediaServiceUrl: process.env.MEDIA_SERVICE_URL ?? "http://localhost:4001",
  authServiceUrl: process.env.AUTH_SERVICE_URL ?? "http://localhost:4002",
  emailServiceUrl: process.env.EMAIL_SERVICE_URL ?? "http://localhost:4003",
  meetingsServiceUrl: process.env.MEETINGS_SERVICE_URL ?? "http://localhost:4005",
  redisUrl: process.env.REDIS_URL ?? "redis://localhost:6379",
  rateLimitPoints: num("RATE_LIMIT_POINTS", 120),
  rateLimitDuration: num("RATE_LIMIT_DURATION", 60),
  logLevel: process.env.LOG_LEVEL ?? "info",
  // Optional TLS: when both are set the gateway serves HTTPS (needed when the
  // frontend is HTTPS, otherwise browsers block API/websocket calls as mixed
  // content). Point at the same certs the Vite dev server uses.
  tlsKeyPath,
  tlsCertPath,
};
