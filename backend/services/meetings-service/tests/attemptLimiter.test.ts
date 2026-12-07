import { describe, expect, test } from "vitest";
import { createAttemptLimiter } from "../src/services/attemptLimiter.js";

describe("createAttemptLimiter", () => {
  test("allows up to the limit, then refuses", () => {
    const limiter = createAttemptLimiter(10, 15 * 60 * 1000);
    const now = 1_000_000;
    for (let i = 0; i < 10; i++) {
      expect(limiter.allow("1.2.3.4:Ab3dEf7hJk", now)).toBe(true);
    }
    expect(limiter.allow("1.2.3.4:Ab3dEf7hJk", now)).toBe(false);
    expect(limiter.allow("1.2.3.4:Ab3dEf7hJk", now)).toBe(false);
  });

  test("limits per key: another IP or code is unaffected", () => {
    const limiter = createAttemptLimiter(2, 60_000);
    const now = 1_000_000;
    expect(limiter.allow("1.1.1.1:AAAA", now)).toBe(true);
    expect(limiter.allow("1.1.1.1:AAAA", now)).toBe(true);
    expect(limiter.allow("1.1.1.1:AAAA", now)).toBe(false);
    expect(limiter.allow("2.2.2.2:AAAA", now)).toBe(true);
    expect(limiter.allow("1.1.1.1:BBBB", now)).toBe(true);
  });

  test("the window resets after it passes", () => {
    const limiter = createAttemptLimiter(2, 60_000);
    const now = 1_000_000;
    expect(limiter.allow("1.1.1.1:AAAA", now)).toBe(true);
    expect(limiter.allow("1.1.1.1:AAAA", now)).toBe(true);
    expect(limiter.allow("1.1.1.1:AAAA", now)).toBe(false);
    expect(limiter.allow("1.1.1.1:AAAA", now + 60_000)).toBe(true);
    expect(limiter.allow("1.1.1.1:AAAA", now + 60_000)).toBe(true);
    expect(limiter.allow("1.1.1.1:AAAA", now + 60_000)).toBe(false);
  });
});
