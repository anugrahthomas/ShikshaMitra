import { describe, expect, test } from "vitest";

// Importing the profile routes pulls in the auth config, which throws
// unless JWT_SECRET is at least 32 chars. Set a test-only secret first.
process.env.JWT_SECRET = "test-secret-that-is-long-enough-1234";

const { profileSchema } = await import("../src/routes/profile.js");

describe("profileSchema", () => {
  test("strips attempts to change classroom role or admin access", () => {
    expect(profileSchema.parse({ name: "Ana", role: "teacher", isAdmin: true })).toEqual({ name: "Ana" });
  });

  test("name and phone still validate", () => {
    expect(profileSchema.parse({ name: "Ana" })).toEqual({ name: "Ana" });
    expect(profileSchema.parse({ phone: "+91 98765 43210" })).toEqual({ phone: "+91 98765 43210" });
    expect(profileSchema.parse({ phone: "" })).toEqual({ phone: null });
    expect(() => profileSchema.parse({ name: "" })).toThrow();
    expect(() => profileSchema.parse({ phone: "abc" })).toThrow();
  });
});
