import { json } from "@/lib/http";
import { usingDb } from "@/lib/store";

export const dynamic = "force-dynamic";

export async function GET() {
  return json({
    ok: true,
    service: "glowleaf-outreach",
    storage: usingDb() ? "postgres" : "memory",
    reader: process.env.GEMINI_API_KEY && process.env.AI_DISABLED !== "1" ? "gemini + rules fallback" : "rules",
    email: process.env.RESEND_API_KEY ? "resend" : "logged only",
  });
}
