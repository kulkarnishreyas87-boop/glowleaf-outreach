import { createHmac, timingSafeEqual } from "node:crypto";
import { findOpenInviteBySender, handleReply } from "@/lib/service";
import { isInboundSeen, markInboundSeen } from "@/lib/store";
import { json, newestPart } from "@/lib/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** Verifies a Resend (Svix) webhook signature when RESEND_WEBHOOK_SECRET is set. */
function verify(raw: string, h: Headers): boolean {
  const secret = process.env.RESEND_WEBHOOK_SECRET;
  if (!secret) return true;
  const id = h.get("svix-id"), ts = h.get("svix-timestamp"), sig = h.get("svix-signature");
  if (!id || !ts || !sig) return false;
  if (Math.abs(Date.now() / 1000 - Number(ts)) > 600) return false;
  const key = Buffer.from(secret.replace(/^whsec_/, ""), "base64");
  const expected = createHmac("sha256", key).update(`${id}.${ts}.${raw}`).digest();
  return sig.split(" ").some((part) => {
    const b64 = part.split(",")[1];
    if (!b64) return false;
    const got = Buffer.from(b64, "base64");
    return got.length === expected.length && timingSafeEqual(got, expected);
  });
}

/** Resend "email.received" webhook: fetch the reply, match it to its invite, run the rules. */
export async function POST(req: Request) {
  const raw = await req.text();
  if (!verify(raw, req.headers)) return json({ ok: false, error: "bad signature" }, 401);
  let evt: { type?: string; data?: { email_id?: string; from?: string; subject?: string } };
  try { evt = JSON.parse(raw); } catch { return json({ ok: false, error: "invalid JSON" }, 400); }
  if (evt.type !== "email.received" || !evt.data?.email_id) return json({ ok: true, ignored: true });
  const emailId = evt.data.email_id;
  if (await isInboundSeen(emailId)) return json({ ok: true, duplicate: true });

  const key = process.env.RESEND_API_KEY;
  let text = "";
  let subject = evt.data.subject ?? "";
  let from = evt.data.from ?? "";
  if (key) {
    const res = await fetch(`https://api.resend.com/emails/receiving/${encodeURIComponent(emailId)}`, { headers: { Authorization: `Bearer ${key}` }, signal: AbortSignal.timeout(10000) }).catch(() => null);
    if (res?.ok) {
      const e = (await res.json()) as { text?: string | null; html?: string | null; subject?: string; from?: string };
      text = e.text ?? (e.html ? e.html.replace(/<br\s*\/?>/gi, "\n").replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ") : "");
      subject = e.subject ?? subject;
      from = e.from ?? from;
    }
  }
  // Body not fetched: answer 502 so Resend retries later instead of losing the reply.
  if (key && !text.trim()) return json({ ok: false, error: "could not fetch the email body yet; please retry" }, 502);
  // Invite id from the subject ([INV-001] or a bare INV-001); failing that, the sender's open invite.
  let inviteId = subject.match(/\[([A-Za-z0-9_\-]+)\]/)?.[1] ?? subject.match(/\b(INV-[A-Za-z0-9_\-]+)\b/i)?.[1];
  let campaignId: string | undefined;
  if (!inviteId && from) {
    const hit = await findOpenInviteBySender(from);
    if (hit) { inviteId = hit.invite_id; campaignId = hit.campaign_id; }
  }
  if (!inviteId) return json({ ok: true, ignored: "could not tell which invitation this reply is about" });
  const r = await handleReply({ invite_id: inviteId, campaign_id: campaignId, text: newestPart(text), from, inbound_id: emailId });
  // Mark it handled only now; a crash above leaves it unmarked so the retry is processed.
  await markInboundSeen(emailId);
  return json(r, 200);
}
