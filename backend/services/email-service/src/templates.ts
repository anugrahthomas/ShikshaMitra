export type TemplateName =
  | "verify-email"
  | "welcome"
  | "password-reset"
  | "password-changed"
  | "invite";

export interface TemplateData {
  name?: string;
  link?: string;
  /** who invited the recipient (invite template) */
  inviter?: string;
  /** the role the recipient is invited as (invite template) */
  role?: string;
}

export interface RenderedTemplate {
  subject: string;
  text: string;
  html: string;
}

const APP_NAME = "Last";

function esc(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function greeting(name?: string): string {
  return name ? `Hi ${name},` : "Hi,";
}

function shell(title: string, inner: string): string {
  return `<!DOCTYPE html>
<html>
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>
<body style="margin:0;padding:0;background:#f4f4f5;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;">
<div style="max-width:560px;margin:32px auto;padding:32px;background:#ffffff;border-radius:12px;">
<h1 style="font-size:20px;color:#18181b;margin:0 0 16px;">${esc(title)}</h1>
${inner}
<p style="font-size:12px;color:#71717a;margin:32px 0 0;">— The ${APP_NAME} team</p>
</div>
</body>
</html>`;
}

function cta(label: string, link?: string): string {
  if (!link) return "";
  const safe = esc(link);
  return `<p style="margin:24px 0;"><a href="${safe}" style="display:inline-block;background:#059669;color:#ffffff;text-decoration:none;padding:12px 24px;border-radius:8px;font-weight:600;">${esc(label)}</a></p>
<p style="font-size:12px;color:#71717a;">Or paste this link into your browser:<br><a href="${safe}" style="color:#059669;word-break:break-all;">${safe}</a></p>`;
}

export const templates: Record<TemplateName, (data: TemplateData) => RenderedTemplate> = {
  "verify-email": ({ name, link }) => ({
    subject: "Verify your email address",
    text: [
      greeting(name),
      "",
      "Thanks for signing up. Please verify your email address by opening the link below:",
      "",
      link ?? "(no verification link was provided)",
      "",
      "This link expires in 24 hours.",
      "",
      `— The ${APP_NAME} team`,
    ].join("\n"),
    html: shell(
      "Verify your email address",
      `<p style="color:#3f3f46;">${esc(greeting(name))}</p>
<p style="color:#3f3f46;">Thanks for signing up. Please verify your email address:</p>
${cta("Verify email", link)}
<p style="font-size:12px;color:#71717a;">This link expires in 24 hours.</p>`,
    ),
  }),

  welcome: ({ name }) => ({
    subject: `Welcome to ${APP_NAME}!`,
    text: [
      greeting(name),
      "",
      `Welcome to ${APP_NAME}! Your account is ready — you can now sign in and start calling.`,
      "",
      `— The ${APP_NAME} team`,
    ].join("\n"),
    html: shell(
      `Welcome to ${APP_NAME}!`,
      `<p style="color:#3f3f46;">${esc(greeting(name))}</p>
<p style="color:#3f3f46;">Your account is ready — you can now sign in and start calling.</p>`,
    ),
  }),

  "password-reset": ({ name, link }) => ({
    subject: "Reset your password",
    text: [
      greeting(name),
      "",
      "We received a request to reset your password. Open the link below to choose a new one:",
      "",
      link ?? "(no reset link was provided)",
      "",
      "This link expires in 1 hour. If you didn't ask for a password reset, you can safely ignore this email.",
      "",
      `— The ${APP_NAME} team`,
    ].join("\n"),
    html: shell(
      "Reset your password",
      `<p style="color:#3f3f46;">${esc(greeting(name))}</p>
<p style="color:#3f3f46;">We received a request to reset your password. Choose a new one below:</p>
${cta("Reset password", link)}
<p style="font-size:12px;color:#71717a;">This link expires in 1 hour. If you didn't ask for a password reset, you can safely ignore this email.</p>`,
    ),
  }),

  "password-changed": ({ name }) => ({
    subject: "Your password was changed",
    text: [
      greeting(name),
      "",
      "This is a security notice: the password for your account was just changed.",
      "",
      "If this was you, no further action is needed. If you didn't make this change, please contact us immediately so we can secure your account.",
      "",
      `— The ${APP_NAME} team`,
    ].join("\n"),
    html: shell(
      "Your password was changed",
      `<p style="color:#3f3f46;">${esc(greeting(name))}</p>
<p style="color:#3f3f46;">This is a security notice: the password for your account was just changed.</p>
<p style="color:#3f3f46;">If this was you, no further action is needed. If you didn't make this change, please contact us immediately so we can secure your account.</p>`,
    ),
  }),

  invite: ({ name, link, inviter, role }) => ({
    subject: `You're invited to join ${APP_NAME}`,
    text: [
      greeting(name),
      "",
      `${inviter ?? "Someone"} invited you to join ${APP_NAME} as a ${role ?? "student"}.`,
      "",
      "Create your account with the link below:",
      "",
      link ?? "(no invitation link was provided)",
      "",
      "This invitation expires in 7 days.",
      "",
      `— The ${APP_NAME} team`,
    ].join("\n"),
    html: shell(
      `You're invited to join ${APP_NAME}`,
      `<p style="color:#3f3f46;">${esc(greeting(name))}</p>
<p style="color:#3f3f46;">${esc(inviter ?? "Someone")} invited you to join ${APP_NAME} as a <strong>${esc(role ?? "student")}</strong>.</p>
${cta("Create your account", link)}
<p style="font-size:12px;color:#71717a;">This invitation expires in 7 days.</p>`,
    ),
  }),
};
