import "server-only";
import { site } from "./config";

/*
 * Minimal transactional email sender built on the Resend HTTP API (no SDK
 * dependency — just fetch). Configure with environment variables:
 *   RESEND_API_KEY  — your Resend API key (required to actually send)
 *   EMAIL_FROM      — verified sender, e.g. "Musbak Academy <noreply@yourdomain>"
 *   EMAIL_TO        — where academy notifications land (defaults to site.email)
 *
 * When RESEND_API_KEY is not set the function is a graceful no-op and returns
 * false, so callers can still save the record and succeed without email.
 */
export type SendEmailInput = {
  subject: string;
  html: string;
  text?: string;
  to?: string;
  replyTo?: string;
};

export const academyEmailTo = (): string => process.env.EMAIL_TO?.trim() || site.email;

export async function sendEmail({ subject, html, text, to, replyTo }: SendEmailInput): Promise<boolean> {
  const apiKey = process.env.RESEND_API_KEY?.trim();
  if (!apiKey) return false;
  const from = process.env.EMAIL_FROM?.trim() || "Musbak Academy <onboarding@resend.dev>";
  const recipient = to?.trim() || academyEmailTo();
  try {
    const response = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        from,
        to: [recipient],
        subject,
        html,
        ...(text ? { text } : {}),
        ...(replyTo ? { reply_to: replyTo } : {}),
      }),
    });
    return response.ok;
  } catch {
    return false;
  }
}

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}
