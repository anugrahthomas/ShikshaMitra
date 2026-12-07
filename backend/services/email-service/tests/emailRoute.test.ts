import { afterAll, expect, test } from "vitest";
import express from "express";

// Env must be set before the email modules (and their config) load.
process.env.EMAIL_SERVICE_API_KEY = "test-key";
process.env.EMAIL_API_PROVIDER = "resend";
process.env.EMAIL_API_KEY = "test-resend-key";
process.env.EMAIL_API_FROM = "noreply@example.com";

const { initMailer } = await import("../src/mailer.js");
const { emailRouter } = await import("../src/routes/email.js");
const { jsonErrorHandler } = await import("../src/middleware/jsonErrorHandler.js");

// Keep the real fetch for the test client; the mailer gets a stub that
// pretends the email API accepted the message, and records what it sent.
const realFetch = globalThis.fetch;
let lastApiBody: Record<string, unknown> | null = null;
globalThis.fetch = (async (_input: unknown, init?: { body?: unknown }) => {
  if (init && typeof init.body === "string") {
    lastApiBody = JSON.parse(init.body) as Record<string, unknown>;
  }
  return {
    ok: true,
    status: 200,
    json: async () => ({ id: "test-message-id" }),
    text: async () => "",
  };
}) as typeof fetch;

initMailer();

const app = express();
app.use(express.json({ limit: "256kb" }));
app.use(emailRouter);
app.use(jsonErrorHandler);

const server = app.listen(0);
await new Promise<void>((resolve) => {
  server.on("listening", () => resolve());
});
const address = server.address();
const port = typeof address === "object" && address !== null ? address.port : 0;
const base = "http://127.0.0.1:" + String(port);

afterAll(() => {
  server.close();
});

test("invite template sends with the inviter and role, not the defaults", async () => {
  const res = await realFetch(base + "/api/email/send", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-api-key": "test-key",
    },
    body: JSON.stringify({
      to: "new@example.com",
      template: "invite",
      data: {
        name: "Ana",
        link: "https://example.com/invite?token=abc",
        inviter: "Priya",
        role: "teacher",
      },
    }),
  });
  expect(res.status).toBe(200);
  const body = (await res.json()) as { ok: boolean; provider: string; messageId?: string };
  expect(body.ok).toBe(true);
  expect(body.provider).toBe("email-api");
  expect(body.messageId).toBe("test-message-id");
  expect(lastApiBody).not.toBe(null);
  const text = String(lastApiBody && lastApiBody.text ? lastApiBody.text : "");
  const html = String(lastApiBody && lastApiBody.html ? lastApiBody.html : "");
  expect(text.includes("Priya invited you")).toBe(true);
  expect(text.includes("as a teacher")).toBe(true);
  expect(text.includes("Someone invited you as a student")).toBe(false);
  expect(html.includes("Priya")).toBe(true);
  expect(html.includes("teacher")).toBe(true);
});

test("invite template without inviter and role falls back to the defaults", async () => {
  lastApiBody = null;
  const res = await realFetch(base + "/api/email/send", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-api-key": "test-key",
    },
    body: JSON.stringify({
      to: "new@example.com",
      template: "invite",
      data: { name: "Ana", link: "https://example.com/invite?token=abc" },
    }),
  });
  expect(res.status).toBe(200);
  const text = String(lastApiBody && lastApiBody.text ? lastApiBody.text : "");
  expect(text.includes("Someone invited you as a student")).toBe(true);
});

test("unknown template is still rejected", async () => {
  const res = await realFetch(base + "/api/email/send", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-api-key": "test-key",
    },
    body: JSON.stringify({
      to: "new@example.com",
      template: "carrier-pigeon",
      data: {},
    }),
  });
  expect(res.status).toBe(400);
  const body = (await res.json()) as { error: string };
  expect(body.error).toMatch(/unknown template/);
  expect(body.error.includes("invite")).toBe(true);
});

test("malformed JSON body is a JSON 400, not an HTML error page", async () => {
  const res = await realFetch(base + "/api/email/send", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-api-key": "test-key",
    },
    body: "{not json",
  });
  expect(res.status).toBe(400);
  expect(String(res.headers.get("content-type"))).toMatch(/application\/json/);
  const body = (await res.json()) as { error: string };
  expect(body.error).toBe("malformed JSON body");
});
