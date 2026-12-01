import { createCampaign, view } from "@/lib/service";
import { listCampaigns } from "@/lib/store";
import { cors, json, str } from "@/lib/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

export const OPTIONS = cors;

/**
 * Upload a roster. Accepts:
 *  - multipart/form-data with the .xlsx in any file field (usually "file")
 *  - the raw .xlsx bytes as the request body
 *  - JSON { "file_base64": "...", "file_name": "roster.xlsx" }
 * Optional (form fields, JSON keys or query): reminder_after_min, no_response_after_min, deadline_min.
 */
export async function POST(req: Request) {
  try {
    const url = new URL(req.url);
    const type = req.headers.get("content-type") || "";
    let buf: Buffer = Buffer.alloc(0);
    let name = "roster.xlsx";
    const opts: Record<string, string | undefined> = Object.fromEntries(url.searchParams);
    if (type.includes("multipart/form-data")) {
      const fd = await req.formData();
      let file: File | null = null;
      for (const [k, v] of fd.entries()) {
        if (typeof v === "string") opts[k] = v;
        else if (!file || k === "file") file = v;
      }
      if (file) { buf = Buffer.from(await file.arrayBuffer()); name = file.name || name; }
    } else if (type.includes("application/json")) {
      const j = (await req.json().catch(() => ({}))) as Record<string, unknown>;
      for (const [k, v] of Object.entries(j)) if (typeof v !== "object") opts[k] = String(v);
      const b64 = str(j.file_base64 ?? j.file ?? j.data);
      if (b64) buf = Buffer.from(b64.replace(/^data:[^,]*,/, ""), "base64");
      name = str(j.file_name) ?? name;
    } else {
      buf = Buffer.from(await req.arrayBuffer());
      name = str(url.searchParams.get("file_name")) ?? name;
    }
    const num = (k: string) => { const v = Number(opts[k]); return Number.isFinite(v) && v > 0 ? v : undefined; };
    const timing = Object.fromEntries(
      (["reminder_after_min", "no_response_after_min", "deadline_min"] as const).map((k) => [k, num(k)]).filter(([, v]) => v !== undefined),
    );
    const ns = String(opts.negotiation ?? opts.style ?? "").toLowerCase();
    const style = ns === "standard" || ns === "firm" ? (ns as "standard" | "firm") : undefined;
    const r = await createCampaign(buf, name, { timing, style });
    if (!r.ok) {
      return json({
        ok: false,
        error: "The roster has problems. Nothing was sent to any creator.",
        errors: r.issues.map((i) => i.message),
        issues: r.issues,
        manager_notified: r.notified.map((e) => ({ to: e.to, subject: e.subject, delivery: e.delivery })),
      }, 422);
    }
    return json({ ok: true, ...view(r.campaign) }, 201);
  } catch (e) {
    return json({ ok: false, error: `Could not process the upload: ${(e as Error).message}`, errors: [(e as Error).message] }, 400);
  }
}

export async function GET() {
  try {
    const list = await listCampaigns(20);
    return json({ ok: true, campaigns: list.map((c) => { const v = view(c); return { campaign_id: v.campaign_id, created_at: v.created_at, file_name: v.file_name, metrics: v.metrics, all_closed: v.all_closed }; }) });
  } catch (e) {
    return json({ ok: false, error: (e as Error).message }, 500);
  }
}
