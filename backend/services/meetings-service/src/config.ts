import "dotenv/config";

function num(name: string, fallback: number): number {
  const v = Number(process.env[name]);
  return Number.isFinite(v) && v > 0 ? v : fallback;
}

const jwtSecret = process.env.JWT_SECRET ?? "";
if (jwtSecret.length < 32) {
  throw new Error("JWT_SECRET must be set and at least 32 characters long (must match auth-service)");
}

export const config = {
  port: num("PORT", 4005),
  corsOrigin: process.env.CORS_ORIGIN ?? "http://localhost:5173",
  frontendUrl: (process.env.FRONTEND_URL ?? "http://localhost:5173").replace(/\/$/, ""),
  jwtSecret,
  /**
   * Attendance reports: shared secret the media-service sends as the
   * x-internal-api-key header when it POSTs a finished report. Must be
   * the same value as INTERNAL_API_KEY in the media-service. When
   * unset, the internal attendance POST always answers 401.
   */
  internalApiKey: process.env.INTERNAL_API_KEY ?? "",
  /** MongoDB connection string (Prisma). Own database: lastmeetings. */
  databaseUrl: process.env.DATABASE_URL ?? "mongodb://localhost:27017/lastmeetings",
  logLevel: process.env.LOG_LEVEL ?? "info",
};
