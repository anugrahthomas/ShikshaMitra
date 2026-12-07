import { Router } from "express";
import { templates, type TemplateName } from "../templates.js";
import { providerStatus, sendMail } from "../mailer.js";
import { requireApiKey } from "../middleware/apiKey.js";
import { rateLimit } from "../middleware/rateLimit.js";
import { logger } from "../logger.js";

export const emailRouter = Router();

const TEMPLATE_NAMES: TemplateName[] = [
  "verify-email",
  "welcome",
  "password-reset",
  "password-changed",
  "invite",
];

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null;
}

function cleanRecipients(raw: unknown): string[] {
  const list = Array.isArray(raw) ? raw : [raw];
  return list
    .map((s) => (typeof s === "string" ? s.trim() : ""))
    .filter((s) => s.length > 0);
}

// Public — no API key.
emailRouter.get("/api/email/health", (_req, res) => {
  res.json({ ok: true, service: "email-service", providers: providerStatus() });
});

emailRouter.post(
  "/api/email/send",
  requireApiKey,
  rateLimit(),
  async (req, res): Promise<void> => {
    const body: unknown = req.body;
    if (!isRecord(body)) {
      res.status(400).json({ error: "body must be a JSON object" });
      return;
    }

    const to = cleanRecipients(body.to);
    if (to.length === 0) {
      res.status(400).json({ error: '"to" must be a non-empty string or array of strings' });
      return;
    }

    let subject: string;
    let text: string | undefined;
    let html: string | undefined;

    if (body.template !== undefined) {
      // Template mode: render subject/text/html from the registry.
      if (
        typeof body.template !== "string" ||
        !(TEMPLATE_NAMES as string[]).includes(body.template)
      ) {
        res.status(400).json({
          error: `unknown template (expected one of: ${TEMPLATE_NAMES.join(", ")})`,
        });
        return;
      }
      const data = isRecord(body.data) ? body.data : {};
      const rendered = templates[body.template as TemplateName]({
        name: typeof data.name === "string" ? data.name : undefined,
        link: typeof data.link === "string" ? data.link : undefined,
        inviter: typeof data.inviter === "string" ? data.inviter : undefined,
        role: typeof data.role === "string" ? data.role : undefined,
      });
      subject = rendered.subject;
      text = rendered.text;
      html = rendered.html;
    } else {
      // Custom mode: subject + (text or html) required.
      if (typeof body.subject !== "string" || body.subject.trim().length === 0) {
        res.status(400).json({ error: '"subject" is required when no template is given' });
        return;
      }
      const hasText = typeof body.text === "string" && body.text.length > 0;
      const hasHtml = typeof body.html === "string" && body.html.length > 0;
      if (!hasText && !hasHtml) {
        res.status(400).json({
          error: 'either "text" or "html" is required when no template is given',
        });
        return;
      }
      subject = body.subject;
      text = hasText ? (body.text as string) : undefined;
      html = hasHtml ? (body.html as string) : undefined;
    }

    try {
      const result = await sendMail({ to, subject, text, html });
      res.json({
        ok: true,
        provider: result.provider,
        ...(result.messageId ? { messageId: result.messageId } : {}),
      });
    } catch (err) {
      logger.error(`send failed: ${err instanceof Error ? err.message : String(err)}`);
      res.status(502).json({ error: "all email providers failed" });
    }
  },
);
