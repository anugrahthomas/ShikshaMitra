import "dotenv/config";

function num(name: string, fallback: number): number {
  const v = Number(process.env[name]);
  return Number.isFinite(v) && v > 0 ? v : fallback;
}

function bool(name: string, fallback: boolean): boolean {
  const v = process.env[name];
  if (v === undefined) return fallback;
  return v.toLowerCase() === "true";
}

function required(name: string): string {
  const v = process.env[name];
  if (!v) throw new Error(`[email-service] missing required env var ${name}`);
  return v;
}

export type EmailApiProvider = "" | "resend" | "sendgrid";

function emailApiProvider(): EmailApiProvider {
  const v = (process.env.EMAIL_API_PROVIDER ?? "").toLowerCase();
  if (v === "resend" || v === "sendgrid") return v;
  if (v !== "") {
    throw new Error(
      "[email-service] unknown EMAIL_API_PROVIDER " +
        JSON.stringify(v) +
        " (expected \"resend\", \"sendgrid\", or empty)",
    );
  }
  return "";
}

export interface SmtpConfig {
  host: string;
  port: number;
  user: string;
  pass: string;
  secure: boolean;
  fromEmail: string;
  fromName: string;
}

/** Returns null when the provider is not configured (HOST unset). */
function smtpConfig(prefix: "SMTP_PRIMARY" | "SMTP_FALLBACK"): SmtpConfig | null {
  const host = process.env[prefix + "_HOST"];
  if (!host) return null;
  const cfg: SmtpConfig = {
    host,
    port: num(prefix + "_PORT", 587),
    user: process.env[prefix + "_USER"] ?? "",
    pass: process.env[prefix + "_PASS"] ?? "",
    secure: bool(prefix + "_SECURE", false),
    fromEmail: process.env[prefix + "_FROM_EMAIL"] ?? "",
    fromName: process.env[prefix + "_FROM_NAME"] ?? "",
  };
  // A half-configured primary SMTP host can never send: user/pass/from are
  // all required to build the transport and the From header. Log loudly
  // instead of failing silently at send time. (console, not the winston
  // logger: logger.ts imports this config module, so importing it here
  // would be a circular import.)
  if (prefix === "SMTP_PRIMARY" && (!cfg.user || !cfg.pass || !cfg.fromEmail)) {
    console.error(
      "[email-service] SMTP_PRIMARY_HOST is set but SMTP_PRIMARY_USER, " +
        "SMTP_PRIMARY_PASS or SMTP_PRIMARY_FROM_EMAIL is empty — " +
        "SMTP primary mail will fail",
    );
  }
  return cfg;
}

export const config = {
  port: num("PORT", 4003),
  apiKey: required("EMAIL_SERVICE_API_KEY"),
  smtpPrimary: smtpConfig("SMTP_PRIMARY"),
  smtpFallback: smtpConfig("SMTP_FALLBACK"),
  emailApiProvider: emailApiProvider(),
  emailApiKey: process.env.EMAIL_API_KEY ?? "",
  emailApiFrom: process.env.EMAIL_API_FROM ?? "",
  redisUrl: process.env.REDIS_URL ?? "redis://localhost:6379",
  rateLimitPoints: num("RATE_LIMIT_POINTS", 120),
  rateLimitDuration: num("RATE_LIMIT_DURATION", 60),
  logLevel: process.env.LOG_LEVEL ?? "info",
};
