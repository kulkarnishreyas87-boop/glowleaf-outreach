import { json } from "@/lib/http";
import { usingDb } from "@/lib/store";
import { readByGemini, lastAiError } from "@/lib/reader";

export const dynamic = "force-dynamic";

/** Mode check. ?ai=1 also runs one tiny Gemini read to confirm the reader works. */
export async function GET(req: Request) {
  const body: Record<string, unknown> = {
    ok: true,
    service: "glowleaf-outreach",
    storage: usingDb() ? "postgres" : "memory",
    reader: process.env.GEMINI_API_KEY && process.env.AI_DISABLED !== "1" ? "gemini + rules fallback" : "rules",
    email: process.env.RESEND_API_KEY ? "resend" : "logged only",
    last_ai_error: lastAiError,
  };
  if (new URL(req.url).searchParams.get("ai") === "1") {
    const r = await readByGemini("Yes, I'll do it for 12k", { offeredFee: 10000, deliverables: "1 Reel", campaign: "Test", lastMessageFromBrand: "" });
    body.ai_check = r ? { ok: true, intent: r.intent, fee: r.fee } : { ok: false, error: lastAiError };
  }
  return json(body);
}
