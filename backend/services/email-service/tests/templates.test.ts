import { expect, test } from "vitest";
import { templates } from "../src/templates.js";

const LINK = "https://example.com/verify?token=abc";

test("verify-email renders subject, link and expiry in both bodies", () => {
  const rendered = templates["verify-email"]({ name: "Ana", link: LINK });
  expect(rendered.subject).toBe("Verify your email address");
  expect(rendered.text).toMatch(/Hi Ana,/);
  expect(rendered.text.includes(LINK)).toBeTruthy();
  expect(rendered.text.includes("24 hours")).toBeTruthy();
  expect(rendered.html.includes(LINK)).toBeTruthy();
  expect(rendered.html.includes("Verify email")).toBeTruthy();
});

test("verify-email without a link says so in text and has no CTA in html", () => {
  const rendered = templates["verify-email"]({ name: "Ana" });
  expect(rendered.text.includes("(no verification link was provided)")).toBeTruthy();
  expect(rendered.html.includes("href=")).toBe(false);
});

test("templates escape HTML in names and links", () => {
  const rendered = templates["verify-email"]({
    name: "<b>Ana</b>",
    link: "https://example.com/?a=1&b=2",
  });
  expect(rendered.html.includes("<b>Ana</b>")).toBe(false);
  expect(rendered.html.includes("&lt;b&gt;Ana&lt;/b&gt;")).toBeTruthy();
  expect(rendered.html.includes("a=1&amp;b=2")).toBeTruthy();
  // The plain-text body is not HTML, so the name stays raw there.
  expect(rendered.text.includes("<b>Ana</b>")).toBeTruthy();
});

test("templates greet without a name", () => {
  const rendered = templates.welcome({});
  expect(rendered.text).toMatch(/^Hi,/);
  expect(rendered.subject).toBe("Welcome to Last!");
  expect(rendered.text.includes("Your account is ready")).toBeTruthy();
});

test("password-reset renders the 1-hour expiry", () => {
  const rendered = templates["password-reset"]({ name: "Ana", link: LINK });
  expect(rendered.subject).toBe("Reset your password");
  expect(rendered.text.includes(LINK)).toBeTruthy();
  expect(rendered.text.includes("1 hour")).toBeTruthy();
  expect(rendered.html.includes("Reset password")).toBeTruthy();
});

test("password-changed is a notice with no link", () => {
  const rendered = templates["password-changed"]({ name: "Ana" });
  expect(rendered.subject).toBe("Your password was changed");
  expect(rendered.text.includes("just changed")).toBeTruthy();
  expect(rendered.html.includes("href=")).toBe(false);
});
