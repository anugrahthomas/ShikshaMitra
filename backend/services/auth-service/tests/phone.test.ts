import { describe, expect, test } from "vitest";

// Importing the phone routes pulls in the auth config, which throws unless
// JWT_SECRET is at least 32 chars. Set a test-only secret first.
process.env.JWT_SECRET = "test-secret-that-is-long-enough-1234";

const { checkSendCodeLimit } = await import("../src/routes/phone.js");

// Fixed clock so the cooldown / daily-cap behaviour is deterministic.
// Each test uses its own user ids and numbers: the limiter maps live in
// the module and are shared across tests in this file.
const T0 = 1_800_000_000_000;
const MINUTE = 61 * 1000;

describe("checkSendCodeLimit", () => {
  test("first send is allowed, an immediate second hits the cooldown", () => {
    expect(checkSendCodeLimit("user-cool-1", "+911111111111", T0)).toBeNull();
    const err = checkSendCodeLimit("user-cool-1", "+911111111111", T0 + 1000);
    expect(err).toMatch(/please wait \d+ seconds/);
  });

  test("sending again after the 60-second cooldown is allowed", () => {
    expect(checkSendCodeLimit("user-cool-2", "+912222222222", T0)).toBeNull();
    expect(checkSendCodeLimit("user-cool-2", "+912222222222", T0 + MINUTE)).toBeNull();
  });

  test("per-user daily cap: 10 sends, the 11th is refused", () => {
    for (let i = 0; i < 10; i++) {
      expect(checkSendCodeLimit("user-cap-1", "+913333333333", T0 + i * MINUTE)).toBeNull();
    }
    expect(checkSendCodeLimit("user-cap-1", "+913333333333", T0 + 10 * MINUTE)).toMatch(
      /daily limit.*account/,
    );
  });

  test("per-number daily cap: 10 different users, the 11th is refused", () => {
    for (let i = 0; i < 10; i++) {
      expect(checkSendCodeLimit("user-num-" + i, "+914444444444", T0 + i * MINUTE)).toBeNull();
    }
    expect(checkSendCodeLimit("user-num-10", "+914444444444", T0 + 10 * MINUTE)).toMatch(
      /daily limit.*phone number/,
    );
    // The same user can still send to a different number.
    expect(checkSendCodeLimit("user-num-10", "+915555555555", T0 + 10 * MINUTE)).toBeNull();
  });

  test("caps reset on the next UTC day", () => {
    for (let i = 0; i < 10; i++) {
      expect(checkSendCodeLimit("user-day-1", "+916666666666", T0 + i * MINUTE)).toBeNull();
    }
    expect(checkSendCodeLimit("user-day-1", "+916666666666", T0 + 10 * MINUTE)).not.toBeNull();
    expect(checkSendCodeLimit("user-day-1", "+916666666666", T0 + 25 * 3600 * 1000)).toBeNull();
  });
});
