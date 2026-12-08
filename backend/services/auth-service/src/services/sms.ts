import { config } from "../config.js";
import { logger } from "../logger.js";

/**
 * SMS provider interface for phone verification.
 *
 * The only provider that sends real texts is Twilio (SMS_PROVIDER=twilio
 * with TWILIO_ACCOUNT_SID / TWILIO_AUTH_TOKEN / TWILIO_FROM_NUMBER set).
 * The default `dev` provider only logs that a code was generated — it never
 * sends anything, so phone verification cannot complete against it in
 * production. Choose the provider in .env; the send-code route refuses to
 * run when no working provider is configured.
 */

export interface SmsProvider {
  readonly name: string;
  send(to: string, body: string): Promise<void>;
}

const devProvider: SmsProvider = {
  name: "dev",
  async send(to: string, body: string): Promise<void> {
    // Dev only: local testing mechanism — the code is in the message, which
    // never leaves this log. Never enable this provider outside local
    // development. In production the code body is never logged.
    if (process.env.NODE_ENV === "production") {
      logger.info("[sms:dev] to " + to + ": code generated (body not logged in production)");
      return;
    }
    logger.info("[sms:dev] to " + to + ": " + body);
  },
};

function twilioProvider(): SmsProvider {
  const { twilioAccountSid, twilioAuthToken, twilioFromNumber } = config;
  if (!twilioAccountSid || !twilioAuthToken || !twilioFromNumber) {
    throw new Error(
      "SMS_PROVIDER=twilio needs TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN and TWILIO_FROM_NUMBER",
    );
  }
  return {
    name: "twilio",
    async send(to: string, body: string): Promise<void> {
      const url = `https://api.twilio.com/2010-04-01/Accounts/${twilioAccountSid}/Messages.json`;
      const res = await fetch(url, {
        method: "POST",
        headers: {
          authorization: `Basic ${Buffer.from(`${twilioAccountSid}:${twilioAuthToken}`).toString("base64")}`,
          "content-type": "application/x-www-form-urlencoded",
        },
        body: new URLSearchParams({ To: to, From: twilioFromNumber, Body: body }),
      });
      if (!res.ok) {
        const detail = await res.text().catch(() => "");
        throw new Error(`twilio send failed (${res.status}): ${detail.slice(0, 200)}`);
      }
    },
  };
}

export function smsProvider(): SmsProvider {
  if (config.smsProvider === "twilio") return twilioProvider();
  return devProvider;
}
