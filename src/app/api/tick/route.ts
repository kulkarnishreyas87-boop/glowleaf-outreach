import { tick } from "@/lib/service";
import { getCampaign } from "@/lib/store";
import { cors, json, readBody, str } from "@/lib/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;
export const OPTIONS = cors;

/**
 * Runs reminders, NO_RESPONSE marking, the 2-hour deadline and the summary.
 * Called by the scheduler every few minutes. For demos and tests:
 *   { "campaign_id": "...", "minutes": 45 }  -> acts as if 45 minutes have passed since upload
 *   { "now": "2026-12-01T12:00:00Z" }        -> acts at that time
 */
async function run(params: Record<string, unknown>) {
  try {
    const campaign_id = str(params.campaign_id ?? params.campaignId);
    let now = str(params.now);
    const minutes = Number(params.minutes ?? params.at_minute ?? params.advance_minutes);
    if (campaign_id && Number.isFinite(minutes) && minutes >= 0) {
      const c = await getCampaign(campaign_id);
      if (!c) return json({ ok: false, error: `Campaign ${campaign_id} not found` }, 404);
      now = new Date(Date.parse(c.created_at) + minutes * 60000).toISOString();
    }
    if (now && isNaN(Date.parse(now))) return json({ ok: false, error: "now must be an ISO date-time" }, 400);
    const results = await tick({ campaign_id, now });
    return json({ ok: true, now: now ?? new Date().toISOString(), results });
  } catch (e) {
    return json({ ok: false, error: (e as Error).message }, 500);
  }
}

export async function POST(req: Request) {
  return run({ ...Object.fromEntries(new URL(req.url).searchParams), ...(await readBody(req)) });
}

export async function GET(req: Request) {
  return run(Object.fromEntries(new URL(req.url).searchParams));
}
