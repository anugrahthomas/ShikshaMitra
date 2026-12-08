import { expect, test } from "vitest";
import { validateTlsConfig } from "../src/config.js";

test("half-configured TLS throws", () => {
  expect(() => validateTlsConfig("/tmp/key.pem", "")).toThrow(/TLS misconfigured/);
  expect(() => validateTlsConfig("", "/tmp/cert.pem")).toThrow(/TLS misconfigured/);
});

test("TLS unset or fully set passes", () => {
  expect(() => validateTlsConfig("", "")).not.toThrow();
  expect(() => validateTlsConfig("/tmp/key.pem", "/tmp/cert.pem")).not.toThrow();
});
