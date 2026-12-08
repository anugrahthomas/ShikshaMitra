import { randomInt } from "node:crypto";
import { Router } from "express";
import { z } from "zod";
import * as store from "../store/userStore.js";
import { requireAuth } from "../middleware/requireAuth.js";
import { strictLimiter } from "../middleware/rateLimit.js";
import { sha256Hex } from "../services/tokens.js";
import { smsProvider } from "../services/sms.js";
import { logger } from "../logger.js";
import { config } from "../config.js";

const router = Router();

const PHONE_RE = /^\+?[1-9]\d{7,14}$/;
const CODE_TTL_MS = 10 * 60 * 1000;

const sendCodeSchema = z.object({
  phone: z.string().trim().regex(PHONE_RE, "invalid phone number"),
});

const verifyCodeSchema = z.object({
  code: z.string().trim().regex(/^\d{6}$/, "code must be 6 digits"),
});

// ---------------------------------------------------------------------------
// Send-code throttling (in-memory, matching the limiter style elsewhere).
//   - cooldown: 60 seconds between codes for the same user
//   - daily cap: 10 codes per user per UTC day, and 10 per phone number per day
// The caps stop SMS bombing and code-guessing floods; counts reset at UTC
// midnight. Single-instance only: a second instance keeps its own map.
// ---------------------------------------------------------------------------
const SEND_CODE_COOLDOWN_MS = 60 * 1000;
const SEND_CODE_DAILY_CAP = 10;

interface SendCodeBucket {
  lastSentAt: number;
  day: string;
  count: number;
}

const sendCodeByUser = new Map<string, SendCodeBucket>();
const sendCodeByNumber = new Map<string, SendCodeBucket>();

function sendCodeDay(now: number): string {
  return new Date(now).toISOString().slice(0, 10);
}

function sendCodeBucket(map: Map<string, SendCodeBucket>, key: string, now: number): SendCodeBucket {
  const day = sendCodeDay(now);
  const existing = map.get(key);
  if (existing && existing.day === day) return existing;
  const fresh: SendCodeBucket = { lastSentAt: 0, day, count: 0 };
  map.set(key, fresh);
  return fresh;
}

/**
 * Check the send-code limits for this user/number. Returns an error message
 * when the request must be refused (429), or null when it may proceed. A
 * successful check records the send, so call it only when a code will be sent.
 */
export function checkSendCodeLimit(userId: string, phone: string, now: number = Date.now()): string | null {
  const userBucket = sendCodeBucket(sendCodeByUser, userId, now);
  const numberBucket = sendCodeBucket(sendCodeByNumber, phone, now);
  if (now - userBucket.lastSentAt < SEND_CODE_COOLDOWN_MS) {
    const waitSeconds = Math.ceil((SEND_CODE_COOLDOWN_MS - (now - userBucket.lastSentAt)) / 1000);
    return "please wait " + waitSeconds + " seconds before requesting another code";
  }
  if (userBucket.count >= SEND_CODE_DAILY_CAP) {
    return "daily limit for verification codes reached for this account - try again tomorrow";
  }
  if (numberBucket.count >= SEND_CODE_DAILY_CAP) {
    return "daily limit for verification codes reached for this phone number - try again tomorrow";
  }
  userBucket.lastSentAt = now;
  userBucket.count += 1;
  numberBucket.count += 1;
  return null;
}

/**
 * Send a 6-digit verification code by SMS. The provider is chosen in .env
 * (SMS_PROVIDER=dev logs the code; =twilio sends a real text). With the dev
 * provider the code appears in the auth-service log — local testing only.
 */
router.post("/me/phone/send-code", strictLimiter(), requireAuth, async (req, res, next) => {
  try {
    const { phone } = sendCodeSchema.parse(req.body);
    // The dev provider only logs the code — it must never pretend to send
    // in production, where the code would be unrecoverable.
    if (config.smsProvider === "dev" && process.env.NODE_ENV === "production") {
      res.status(503).json({ error: "phone verification is not available" });
      return;
    }
    const limited = checkSendCodeLimit(req.user!.id, phone);
    if (limited) {
      res.status(429).json({ error: limited });
      return;
    }
    const code = String(randomInt(100000, 1000000));
    await store.updateUser(req.user!.id, {
      phone,
      phoneVerified: false,
      phoneVerification: { tokenHash: sha256Hex(code), expiresAt: Date.now() + CODE_TTL_MS },
    });
    try {
      await smsProvider().send(phone, `Your LastCall verification code is ${code}. It expires in 10 minutes.`);
    } catch (err) {
      logger.warn(`sms send failed for ${phone}: ${err instanceof Error ? err.message : String(err)}`);
      res.status(502).json({ error: "could not send the verification code" });
      return;
    }
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

/** Check the code; marks the phone verified on success. */
router.post("/me/phone/verify", strictLimiter(), requireAuth, async (req, res, next) => {
  try {
    const { code } = verifyCodeSchema.parse(req.body);
    const user = await store.findById(req.user!.id);
    if (!user?.phoneVerification || user.phoneVerification.expiresAt < Date.now()) {
      res.status(400).json({ error: "invalid or expired code" });
      return;
    }
    if (user.phoneVerification.tokenHash !== sha256Hex(code)) {
      res.status(400).json({ error: "invalid or expired code" });
      return;
    }
    await store.updateUser(user.id, { phoneVerified: true, phoneVerification: null });
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

export default router;
