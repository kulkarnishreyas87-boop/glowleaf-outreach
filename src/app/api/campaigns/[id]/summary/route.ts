import { NextResponse } from "next/server";
import { tick } from "@/lib/service";
import { summaryLines } from "@/lib/engine";
import { getCampaign } from "@/lib/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** The summary as plain text, one line per invitation: "INV-001 | CONFIRMED | 12000". */
export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  await tick({ campaign_id: id }).catch(() => {});
  const c = await getCampaign(id).catch(() => null);
  if (!c) return new NextResponse(`Campaign ${id} not found\n`, { status: 404, headers: { "Content-Type": "text/plain; charset=utf-8" } });
  return new NextResponse(summaryLines(c.invites).join("\n") + "\n", {
    status: 200,
    headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store", "X-Summary-Sent": c.summary ? "yes" : "no" },
  });
}
