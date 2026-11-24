import { config } from "../config.js";
import { logger } from "../logger.js";

/**
 * Sends a templated email via the email-service.
 * MUST NEVER THROW — signup / login / reset flows must succeed even when
 * the email-service is down. Failures are only logged.
 */
export async function sendTemplate(
  to: string,
  template: string,
  data: Record<string, unknown>,
): Promise<void> {
  try {
    const res = await fetch(`${config.emailServiceUrl}/api/email/send`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        ...(config.emailServiceApiKey ? { "x-api-key": config.emailServiceApiKey } : {}),
      },
      body: JSON.stringify({ to, template, data }),
    });
    if (!res.ok) {
      logger.warn(`email-service responded ${res.status} for template "${template}" → ${to}`);
    }
  } catch (err) {
    logger.warn(
      `email-service unreachable, skipped "${template}" → ${to}: ${
        err instanceof Error ? err.message : String(err)
      }`,
    );
  }
}
