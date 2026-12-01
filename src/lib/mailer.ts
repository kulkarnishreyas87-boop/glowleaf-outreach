/**
 * Sends email through Resend. Without RESEND_API_KEY, emails are only logged.
 * Reserved test domains (example.com, .test, .invalid ...) are never sent to, so test
 * rosters don't create bounces. A failed send is reported, never thrown.
 */

const RESERVED = /@(example\.(com|org|net)|[^@]*\.(test|invalid|example|localhost))$/i;

export type SendResult = { delivery: string; providerId?: string };

export type Mailer = (msg: { to: string; subject: string; text: string; idempotencyKey?: string }) => Promise<SendResult>;

export const resendMailer: Mailer = async ({ to, subject, text, idempotencyKey }) => {
  if (RESERVED.test(to)) return { delivery: "skipped (reserved test address)" };
  const key = process.env.RESEND_API_KEY;
  if (!key || process.env.EMAIL_DISABLED === "1") return { delivery: "logged (email sending not configured)" };
  const from = process.env.EMAIL_FROM || "Glowleaf Partnerships <partnerships@srota.online>";
  const body: Record<string, unknown> = { from, to: [to], subject, text };
  if (process.env.REPLY_TO) body.reply_to = process.env.REPLY_TO;
  try {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json", ...(idempotencyKey ? { "Idempotency-Key": idempotencyKey.slice(0, 256) } : {}) },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(10000),
    });
    const j = (await res.json().catch(() => ({}))) as { id?: string; message?: string };
    if (!res.ok) return { delivery: `failed: ${res.status} ${j.message ?? ""}`.trim() };
    return { delivery: "sent", providerId: j.id };
  } catch (e) {
    return { delivery: `failed: ${(e as Error).message}` };
  }
};

let current: Mailer = resendMailer;
export function getMailer(): Mailer { return current; }
export function setMailer(m: Mailer) { current = m; }
