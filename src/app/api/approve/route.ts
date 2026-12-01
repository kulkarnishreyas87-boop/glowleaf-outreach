import { decideApproval } from "@/lib/service";
import { cors, json, readBody, str } from "@/lib/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;
export const OPTIONS = cors;

/**
 * The brand manager approves or rejects a negotiation move held in firm mode.
 * Body: { "campaign_id": "...", "invite_id": "INV-002", "decision": "approve" | "reject" }
 */
export async function POST(req: Request) {
  try {
    const b = await readBody(req);
    const r = await decideApproval({
      campaign_id: str(b.campaign_id ?? b.campaignId) ?? "",
      invite_id: str(b.invite_id ?? b.inviteId) ?? "",
      decision: str(b.decision ?? b.action) ?? "",
      now: str(b.now),
    });
    return json(r, r.status);
  } catch (e) {
    return json({ ok: false, error: (e as Error).message }, 500);
  }
}
