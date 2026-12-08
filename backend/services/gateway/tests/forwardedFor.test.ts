import { expect, test } from "vitest";
import { appendForwardedFor } from "../src/proxy/forwardedFor.js";

function srcReq(ip: string | undefined, forwardedFor?: string | string[]) {
  const headers: Record<string, unknown> = {};
  if (forwardedFor !== undefined) headers["x-forwarded-for"] = forwardedFor;
  return { ip, headers, socket: { remoteAddress: "10.0.0.9" } };
}

test("sets x-forwarded-for from the client IP when none is present", () => {
  const out = appendForwardedFor({ headers: {} }, srcReq("203.0.113.7"));
  expect(out.headers["x-forwarded-for"]).toBe("203.0.113.7");
});

test("appends to an existing x-forwarded-for instead of replacing it", () => {
  const out = appendForwardedFor({ headers: {} }, srcReq("203.0.113.7", "198.51.100.4"));
  expect(out.headers["x-forwarded-for"]).toBe("198.51.100.4, 203.0.113.7");
});

test("joins an array-valued x-forwarded-for and appends the client IP", () => {
  const out = appendForwardedFor(
    { headers: {} },
    srcReq("203.0.113.7", ["198.51.100.4", "192.0.2.1"]),
  );
  expect(out.headers["x-forwarded-for"]).toBe("198.51.100.4, 192.0.2.1, 203.0.113.7");
});

test("falls back to the socket remote address when req.ip is missing", () => {
  const out = appendForwardedFor({ headers: {} }, srcReq(undefined));
  expect(out.headers["x-forwarded-for"]).toBe("10.0.0.9");
});

test("leaves the options untouched when no IP is known at all", () => {
  const opts = { headers: { "x-other": "keep" } };
  const out = appendForwardedFor(opts, { headers: {}, socket: {} });
  expect(out).toBe(opts);
  expect(out.headers["x-forwarded-for"]).toBe(undefined);
});
