import { resolveEscalation } from "@/lib/service";
import { cors, json, readBody, str } from "@/lib/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;
export const OPTIONS = cors;

/**
 * The brand manager resolves an ESCALATED creator.
 * Body: { "campaign_id", "invite_id", "action": "confirm" | "decline" | "message" | "resume", "fee"?: 12000, "message"?: "..." }
 */
export async function POST(req: Request) {
  try {
    const b = await readBody(req);
    const fee = b.fee === undefined || b.fee === "" ? undefined : Number(b.fee);
    const r = await resolveEscalation({
      campaign_id: str(b.campaign_id ?? b.campaignId) ?? "",
      invite_id: str(b.invite_id ?? b.inviteId) ?? "",
      action: str(b.action ?? b.decision) ?? "",
      fee,
      message: str(b.message ?? b.note),
      now: str(b.now),
    });
    return json(r, r.status);
  } catch (e) {
    return json({ ok: false, error: (e as Error).message }, 500);
  }
}
