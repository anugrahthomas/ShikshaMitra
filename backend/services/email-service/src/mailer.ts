import nodemailer from "nodemailer";
import type { Transporter } from "nodemailer";
import { config, type SmtpConfig } from "./config.js";
import { logger } from "./logger.js";

export type ProviderName = "smtp-primary" | "smtp-fallback" | "email-api";

export interface SendMailInput {
  to: string | string[];
  subject: string;
  text?: string;
  html?: string;
}

export interface SendMailResult {
  provider: ProviderName;
  messageId?: string;
}

interface NormalizedMail {
  to: string[];
  subject: string;
  text?: string;
  html?: string;
}

interface Provider {
  name: ProviderName;
  /** human-readable label used in logs, e.g. "email-api (resend)" */
  label: string;
  send: (mail: NormalizedMail) => Promise<string | undefined>;
}

const providers: Provider[] = [];

function formatFrom(cfg: SmtpConfig): string {
  return cfg.fromName ? `${cfg.fromName} <${cfg.fromEmail}>` : cfg.fromEmail;
}

function addSmtpProvider(name: "smtp-primary" | "smtp-fallback", cfg: SmtpConfig): void {
  const transporter: Transporter = nodemailer.createTransport({
    host: cfg.host,
    port: cfg.port,
    secure: cfg.secure,
    auth: { user: cfg.user, pass: cfg.pass },
  });
  const from = formatFrom(cfg);
  providers.push({
    name,
    label: name,
    send: async (mail) => {
      const info = await transporter.sendMail({
        from,
        to: mail.to,
        subject: mail.subject,
        text: mail.text,
        html: mail.html,
      });
      return info.messageId as string | undefined;
    },
  });
}

async function sendViaEmailApi(mail: NormalizedMail): Promise<string | undefined> {
  const to = mail.to;
  if (config.emailApiProvider === "resend") {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${config.emailApiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from: config.emailApiFrom,
        to,
        subject: mail.subject,
        html: mail.html,
        text: mail.text,
      }),
    });
    if (!res.ok) throw new Error(`resend: HTTP ${res.status} — ${await res.text()}`);
    const body = (await res.json()) as { id?: string };
    return body.id;
  }
  if (config.emailApiProvider === "sendgrid") {
    const res = await fetch("https://api.sendgrid.com/v3/mail/send", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${config.emailApiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        personalizations: [{ to: to.map((email) => ({ email })) }],
        from: { email: config.emailApiFrom },
        subject: mail.subject,
        content: [
          ...(mail.text ? [{ type: "text/plain", value: mail.text }] : []),
          ...(mail.html ? [{ type: "text/html", value: mail.html }] : []),
        ],
      }),
    });
    if (!res.ok) throw new Error(`sendgrid: HTTP ${res.status} — ${await res.text()}`);
    return undefined; // SendGrid answers 202 with an empty body
  }
  throw new Error("email API provider misconfigured");
}

/**
 * Build transports for every configured provider and log which are active.
 * Failover order: smtp-primary → smtp-fallback → email-api.
 * Called once at startup from index.ts.
 */
export function initMailer(): void {
  if (config.smtpPrimary) addSmtpProvider("smtp-primary", config.smtpPrimary);
  if (config.smtpFallback) addSmtpProvider("smtp-fallback", config.smtpFallback);
  if (config.emailApiProvider !== "" && config.emailApiKey && config.emailApiFrom) {
    providers.push({
      name: "email-api",
      label: `email-api (${config.emailApiProvider})`,
      send: sendViaEmailApi,
    });
  }
  for (const p of providers) logger.info(`email provider active: ${p.label}`);
  if (providers.length === 0) {
    logger.warn("no email providers configured — every send will fail");
  }
}

/** Provider availability for the health endpoint (no secrets). */
export function providerStatus(): {
  smtpPrimary: boolean;
  smtpFallback: boolean;
  api: "resend" | "sendgrid" | null;
} {
  const hasApiProvider = providers.some((p) => p.name === "email-api");
  const api: "resend" | "sendgrid" | null =
    hasApiProvider &&
    (config.emailApiProvider === "resend" || config.emailApiProvider === "sendgrid")
      ? config.emailApiProvider
      : null;
  return {
    smtpPrimary: providers.some((p) => p.name === "smtp-primary"),
    smtpFallback: providers.some((p) => p.name === "smtp-fallback"),
    api,
  };
}

function toArray(to: string | string[]): string[] {
  return (Array.isArray(to) ? to : [to])
    .map((s) => (typeof s === "string" ? s.trim() : ""))
    .filter(Boolean);
}

/**
 * Try each configured provider in order. Returns the provider that accepted
 * the mail. Throws only when every configured provider fails (or none is).
 */
export async function sendMail(input: SendMailInput): Promise<SendMailResult> {
  if (providers.length === 0) throw new Error("no email providers configured");
  const to = toArray(input.to);
  const mail: NormalizedMail = {
    to,
    subject: input.subject,
    text: input.text,
    html: input.html,
  };
  let lastError: unknown = null;
  for (const p of providers) {
    try {
      const messageId = await p.send(mail);
      logger.info(`email sent via ${p.label} → ${to.join(", ")}`);
      return { provider: p.name, messageId };
    } catch (err) {
      lastError = err;
      logger.warn(
        `email provider ${p.label} failed: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  }
  throw lastError instanceof Error ? lastError : new Error("all email providers failed");
}
