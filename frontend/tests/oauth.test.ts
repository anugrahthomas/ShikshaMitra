import { describe, expect, test } from "vitest";
import { accessTokenFromHash } from "../src/lib/oauth.ts";

describe("accessTokenFromHash", () => {
  test("reads the token from the callback fragment", () => {
    expect(accessTokenFromHash("#accessToken=abc.def.ghi")).toBe("abc.def.ghi");
  });

  test("URL-decodes the token", () => {
    expect(accessTokenFromHash("#accessToken=abc%2Bdef%2Fghi%3D")).toBe("abc+def/ghi=");
  });

  test("returns null when there is no token in the fragment", () => {
    expect(accessTokenFromHash("#error=access_denied")).toBeNull();
    expect(accessTokenFromHash("")).toBeNull();
    expect(accessTokenFromHash("#")).toBeNull();
  });

  test("does not read a query-string token", () => {
    expect(accessTokenFromHash("?accessToken=abc")).toBeNull();
  });
});

test("shows known OAuth failures without reflecting arbitrary query strings", async () => {
  const { oauthSignInError } = await import("../src/lib/oauth.ts");
  expect(oauthSignInError("oauth_cancelled")).toContain("cancelled");
  expect(oauthSignInError("oauth_connection")).toContain("server");
  expect(oauthSignInError("untrusted error text")).toBeNull();
  expect(oauthSignInError("constructor")).toBeNull();
});
