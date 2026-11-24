import { expect, test } from "vitest";
import { apiErrorMessage } from "../src/store/authApi.ts";

test("apiErrorMessage pulls the backend error out", () => {
  expect(
    apiErrorMessage({ data: { error: "email already registered" } }),
  ).toBe("email already registered");
});

test("apiErrorMessage falls back when the shape is wrong", () => {
  expect(apiErrorMessage({ data: {} })).toBe("Something went wrong");
  expect(apiErrorMessage({ data: { error: "" } })).toBe("Something went wrong");
  expect(apiErrorMessage({ data: { error: 500 } })).toBe("Something went wrong");
  expect(apiErrorMessage(null)).toBe("Something went wrong");
  expect(apiErrorMessage("boom")).toBe("Something went wrong");
});

test("apiErrorMessage uses a custom fallback", () => {
  expect(apiErrorMessage(null, "Try again")).toBe("Try again");
});
