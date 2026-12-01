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
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i].trim();
    if (/^>/.test(l)) continue;
    // "On <date> <name> wrote:" — Gmail and Outlook often wrap it over 2-3 lines.
    const head = [l, lines[i + 1]?.trim() ?? "", lines[i + 2]?.trim() ?? ""];
    const joined2 = head.slice(0, 2).join(" "), joined3 = head.join(" ");
    if (/^On\s.{4,300}\swrote:$/i.test(l) || (/^On\s/i.test(l) && (/wrote:$/i.test(joined2) || /wrote:$/i.test(joined3)))) break;
    if (/^-{2,}\s*Original Message\s*-{2,}/i.test(l) || (/^From:\s.+/i.test(l) && out.length > 0)) break;
    out.push(lines[i]);
  }
  return out.join("\n").trim() || text.trim();
}
