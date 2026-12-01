import { handleReply } from "@/lib/service";
import { cors, json, newestPart, readBody, str } from "@/lib/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;
export const OPTIONS = cors;

/**
 * Plays a creator reply (same path as a real inbound email).
 * Body: { "invite_id": "INV-001", "text": "Yes, 12k works", "from"?: "creator@email", "campaign_id"?: "...", "now"?: ISO time }
 */
export async function POST(req: Request) {
  try {
    const b = await readBody(req);
    const invite_id = str(b.invite_id ?? b.inviteId ?? b.invite);
    const text = str(b.text ?? b.reply ?? b.body ?? b.message);
    const r = await handleReply({
      invite_id: invite_id ?? "",
      text: text ? newestPart(text) : "",
      from: str(b.from ?? b.email),
      campaign_id: str(b.campaign_id ?? b.campaignId),
      now: str(b.now),
    });
    return json({ ...r, ok: r.ok }, r.status);
  } catch (e) {
    return json({ ok: false, error: (e as Error).message }, 500);
  }
}
