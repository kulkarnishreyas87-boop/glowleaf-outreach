import { tick, view } from "@/lib/service";
import { getCampaign } from "@/lib/store";
import { cors, json } from "@/lib/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const OPTIONS = cors;

export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await ctx.params;
    // Catch up on reminders and the deadline before showing the state.
    await tick({ campaign_id: id }).catch(() => {});
    const c = await getCampaign(id);
    if (!c) return json({ ok: false, error: `Campaign ${id} not found` }, 404);
    return json({ ok: true, ...view(c) });
  } catch (e) {
    return json({ ok: false, error: (e as Error).message }, 500);
  }
}
