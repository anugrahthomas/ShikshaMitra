import { describe, expect, test } from "vitest";
import { normalizePhoneNumber } from "../src/lib/phone.ts";

describe("normalizePhoneNumber", () => {
  test("strips spaces, dashes and parens, keeps the leading plus", () => {
    expect(normalizePhoneNumber("+91 98765 43210")).toBe("+919876543210");
    expect(normalizePhoneNumber("+1 (415) 555-0132")).toBe("+14155550132");
    expect(normalizePhoneNumber("98765-43210")).toBe("9876543210");
  });

  test("leaves an already-clean E.164 number alone", () => {
    expect(normalizePhoneNumber("+919876543210")).toBe("+919876543210");
    expect(normalizePhoneNumber("")).toBe("");
  });
});
