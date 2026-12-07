import { describe, expect, test } from "vitest";
import { deviceNameFromUserAgent } from "../src/services/device.js";

// Importing the admin routes pulls in the auth config, which throws unless
// JWT_SECRET is at least 32 chars. Set a test-only secret first.
process.env.JWT_SECRET = "test-secret-that-is-long-enough-1234";

const { parseImportCsv } = await import("../src/routes/admin.js");

describe("deviceNameFromUserAgent", () => {
  test("Chrome on Windows", () => {
    expect(
      deviceNameFromUserAgent(
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36",
      ),
    ).toBe("Chrome on Windows");
  });

  test("Safari on iPhone", () => {
    expect(
      deviceNameFromUserAgent(
        "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1",
      ),
    ).toBe("Safari on iPhone");
  });

  test("Firefox on macOS", () => {
    expect(
      deviceNameFromUserAgent(
        "Mozilla/5.0 (Macintosh; Intel Mac OS X 10.15; rv:132.0) Gecko/20100101 Firefox/132.0",
      ),
    ).toBe("Firefox on macOS");
  });

  test("missing agent", () => {
    expect(deviceNameFromUserAgent(undefined)).toBe("Unknown device");
  });
});

describe("parseImportCsv", () => {
  test("parses a header plus rows, defaults the role to student", () => {
    const { rows, errors } = parseImportCsv(
      "name,email,role\nAna,ana@example.com,teacher\nBen,ben@example.com\n",
    );
    expect(errors).toEqual([]);
    expect(rows).toEqual([
      { name: "Ana", email: "ana@example.com", role: "teacher" },
      { name: "Ben", email: "ben@example.com", role: "student" },
    ]);
  });

  test("handles quoted commas and reports bad rows with line numbers", () => {
    const { rows, errors } = parseImportCsv(
      '"Doe, Jane",jane@example.com,student\nNo Email,not-an-email\n,blank@example.com\nBad Role,bad@example.com,admin\n',
    );
    expect(rows).toEqual([{ name: "Doe, Jane", email: "jane@example.com", role: "student" }]);
    expect(errors).toEqual([
      "line 2: invalid email",
      "line 3: name is required (max 40 chars)",
      "line 4: role must be teacher or student",
    ]);
  });
});
