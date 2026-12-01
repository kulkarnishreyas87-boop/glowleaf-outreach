import { NextResponse } from "next/server";

export function json(data: unknown, status = 200) {
  return NextResponse.json(data, { status, headers: { "Cache-Control": "no-store", "Access-Control-Allow-Origin": "*" } });
}

export function cors() {
  return new NextResponse(null, {
    status: 204,
    headers: { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Methods": "GET,POST,OPTIONS", "Access-Control-Allow-Headers": "Content-Type, Authorization" },
  });
}

/** Reads a JSON or form body without throwing. */
export async function readBody(req: Request): Promise<Record<string, unknown>> {
  const type = req.headers.get("content-type") || "";
  try {
    if (type.includes("application/json")) return ((await req.json()) as Record<string, unknown>) ?? {};
    if (type.includes("form")) {
      const fd = await req.formData();
      const o: Record<string, unknown> = {};
      fd.forEach((v, k) => { if (typeof v === "string") o[k] = v; });
      return o;
    }
    const t = await req.text();
    if (!t.trim()) return {};
    try { return JSON.parse(t); } catch { return { text: t }; }
  } catch {
    return {};
  }
}

export function str(v: unknown): string | undefined {
  if (v === undefined || v === null) return undefined;
  const s = String(v).trim();
  return s ? s : undefined;
}

/** Strips quoted history from an email reply so only the new text is read. */
export function newestPart(text: string): string {
  const lines = text.replace(/\r/g, "").split("\n");
  const out: string[] = [];
  for (const l of lines) {
    if (/^\s*>/.test(l)) continue;
    if (/^On .{4,200}wrote:\s*$/i.test(l.trim()) || /^-{2,}\s*Original Message\s*-{2,}/i.test(l.trim()) || /^From:\s.+/i.test(l.trim()) && out.length > 0) break;
    out.push(l);
  }
  return out.join("\n").trim() || text.trim();
}
