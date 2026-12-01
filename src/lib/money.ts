/**
 * Reads rupee amounts out of free text: "15k", "₹15,000/-", "Rs 12000", "1.5 lakh", "fifteen thousand".
 * Numbers about audience size ("200k followers") are ignored.
 */

const WORDS: Record<string, number> = {
  one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
  eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17,
  eighteen: 18, nineteen: 19, twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60,
  seventy: 70, eighty: 80, ninety: 90,
};

const AUDIENCE = /^\s*(\+\s*)?(followers?|subscribers?|subs|views?|likes?|impressions?|reach|people|fans|audience|%|percent|posts?|reels?|stories|story|videos?|days?|hours?|weeks?|months?|years?|yrs?|mins?|minutes?|k?\s*followers)(?![a-z])/i;
const ASK_BEFORE = /(want|ask(ing)?|charge|charging|quote|rate|fee|for|at|need|expect(ing)?|take|cost|price|do it for|make it|budget|pay me|offer)\W*$/i;
const CURRENCY_BEFORE = /(₹|rs\.?|inr|rupees?)\s*$/i;

export type FeeCandidate = { value: number; index: number; score: number };

function wordsToNumber(text: string): { value: number; index: number; length: number }[] {
  const out: { value: number; index: number; length: number }[] = [];
  const re = /\b((?:(?:one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety)[\s-]*){1,3})\s*(thousand|lakh|lakhs|lac|k)\b/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) {
    const parts = m[1].toLowerCase().split(/[\s-]+/).filter(Boolean);
    let n = 0;
    for (const p of parts) n += WORDS[p] ?? 0;
    const unit = m[2].toLowerCase();
    const mult = unit.startsWith("l") ? 100000 : 1000;
    if (n > 0) out.push({ value: n * mult, index: m.index, length: m[0].length });
  }
  return out;
}

export function feeCandidates(text: string): FeeCandidate[] {
  const cands: FeeCandidate[] = [];
  const re = /(\d{1,3}(?:,\d{2,3})+|\d+(?:\.\d+)?)\s*(k|thousand|lakhs?|lacs?|l)?\b(\s*\/-)?/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) {
    const raw = m[1].replace(/,/g, "");
    let value = parseFloat(raw);
    if (!Number.isFinite(value)) continue;
    const unit = (m[2] || "").toLowerCase();
    if (unit === "k" || unit === "thousand") value *= 1000;
    else if (unit.startsWith("l")) value *= 100000;
    const after = text.slice(m.index + m[0].length, m.index + m[0].length + 20);
    if (AUDIENCE.test(after)) continue;
    const before = text.slice(Math.max(0, m.index - 24), m.index);
    // Very small bare numbers ("2 stories", "1 reel") are not fees.
    if (value < 500) continue;
    let score = 0;
    if (CURRENCY_BEFORE.test(before)) score += 3;
    if (m[3]) score += 2; // "15,000/-"
    if (unit) score += 1;
    if (ASK_BEFORE.test(before)) score += 2;
    cands.push({ value: Math.round(value), index: m.index, score });
  }
  for (const w of wordsToNumber(text)) {
    const after = text.slice(w.index + w.length, w.index + w.length + 20);
    if (AUDIENCE.test(after)) continue;
    const before = text.slice(Math.max(0, w.index - 24), w.index);
    cands.push({ value: w.value, index: w.index, score: 1 + (ASK_BEFORE.test(before) ? 2 : 0) });
  }
  return cands;
}

/** The fee the creator is most likely asking for, or null. */
export function parseFee(text: string): number | null {
  const cands = feeCandidates(text);
  if (!cands.length) return null;
  // Highest score wins; on a tie, the later mention (people usually end with their ask).
  cands.sort((a, b) => b.score - a.score || b.index - a.index);
  return cands[0].value;
}

/** Fee cell from Excel: number, "12000", "12,000", "₹12,000". Returns null when not a usable amount. */
export function parseFeeCell(v: unknown): number | null {
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  if (typeof v !== "string") return null;
  const s = v.replace(/₹|rs\.?|inr|\/-|\s/gi, "").replace(/,/g, "");
  if (!/^-?\d+(\.\d+)?$/.test(s)) return null;
  return parseFloat(s);
}

/** ₹1,50,000 style grouping, done by hand so it doesn't depend on the runtime's locale data. */
export function formatINR(n: number): string {
  const s = String(Math.abs(Math.round(n)));
  const last3 = s.slice(-3);
  const rest = s.slice(0, -3).replace(/\B(?=(\d{2})+(?!\d))/g, ",");
  return (n < 0 ? "-₹" : "₹") + (rest ? rest + "," + last3 : last3);
}
