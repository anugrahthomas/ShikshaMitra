import "dotenv/config";

function num(name: string, fallback: number): number {
  const v = Number(process.env[name]);
  return Number.isFinite(v) && v > 0 ? v : fallback;
}

function str(name: string, fallback: string): string {
  return (process.env[name] ?? fallback).replace(/\/$/, "");
}

const jwtSecret = process.env.JWT_SECRET ?? "";
if (jwtSecret.length < 32) {
  throw new Error("JWT_SECRET must be set and at least 32 characters long");
}

export const config = {
  port: num("PORT", 4002),
  corsOrigin: process.env.CORS_ORIGIN ?? "http://localhost:5173",
  frontendUrl: str("FRONTEND_URL", "http://localhost:5173"),
  /** Public base URL of the gateway — used to build OAuth redirect_uris. */
  publicBaseUrl: str("PUBLIC_BASE_URL", "http://localhost:3000"),
  jwtSecret,
  jwtAccessTtlSeconds: num("JWT_ACCESS_TTL_SECONDS", 900),
  jwtRefreshTtlDays: num("JWT_REFRESH_TTL_DAYS", 7),
  emailServiceUrl: str("EMAIL_SERVICE_URL", "http://localhost:4003"),
  emailServiceApiKey: process.env.EMAIL_SERVICE_API_KEY ?? "",
  googleClientId: process.env.GOOGLE_CLIENT_ID ?? "",
  googleClientSecret: process.env.GOOGLE_CLIENT_SECRET ?? "",
  githubClientId: process.env.GITHUB_CLIENT_ID ?? "",
  githubClientSecret: process.env.GITHUB_CLIENT_SECRET ?? "",
  cookieSecure: process.env.COOKIE_SECURE === "true",
  /** MongoDB connection string (Prisma). */
  databaseUrl: process.env.DATABASE_URL ?? "mongodb://localhost:27017/lastcall",
  /** Avatar upload storage directory — served at /api/auth/uploads. */
  uploadDir: process.env.UPLOAD_DIR ?? "./uploads",
  redisUrl: process.env.REDIS_URL ?? "redis://localhost:6379",
  logLevel: process.env.LOG_LEVEL ?? "info",
  /** Dedicated key for encrypting stored TOTP secrets. Empty means the legacy JWT_SECRET-derived key is used (with a startup warning). */
  totpEncryptionKey: process.env.TOTP_ENCRYPTION_KEY ?? "",
  /** SMS provider for phone verification: "dev" (logs only) or "twilio". */
  smsProvider: process.env.SMS_PROVIDER ?? "dev",
  twilioAccountSid: process.env.TWILIO_ACCOUNT_SID ?? "",
  twilioAuthToken: process.env.TWILIO_AUTH_TOKEN ?? "",
  twilioFromNumber: process.env.TWILIO_FROM_NUMBER ?? "",
};
