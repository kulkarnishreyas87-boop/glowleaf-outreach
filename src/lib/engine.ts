import type { Campaign, EmailKind, InviteRecord, InviteState, Reading } from "./types";
import { formatINR } from "./money";

/**
 * The rule engine. Every fee, limit, count and status is decided here, in plain code.
 * The reader only describes a reply; it never chooses an action.
 */

export type Draft = { kind: EmailKind; audience: "creator" | "manager"; subject: string; body: string };
export type Outcome = { drafts: Draft[]; note: string };

const SIGN = "\n\nWarm regards,\nGlowleaf Partnerships\nGlowleaf Skincare, Mumbai";

export function threadSubject(r: InviteRecord): string {
  return `[${r.invite.invite_id}] Glowleaf collaboration: ${r.invite.campaign}`;
}

function firstName(r: InviteRecord): string {
  return (r.creator.name || "there").split(/\s+/)[0];
}

function brief(r: InviteRecord): string {
  return `Campaign: ${r.invite.campaign}\nDeliverables: ${r.invite.deliverables}\nPost by: ${r.invite.post_deadline}`;
}

const toCreator = (r: InviteRecord, kind: EmailKind, body: string): Draft => ({ kind, audience: "creator", subject: threadSubject(r), body: body + SIGN });

/** True when the brief itself already speaks to the term, so it is not new. */
export function briefCovers(deliverables: string, term: "exclusivity" | "usage"): boolean {
  return term === "exclusivity"
    ? /exclusiv/i.test(deliverables)
    : /\b(usage|reuse|re-use|whitelist|paid ads?|ads? rights|ad usage|licen[cs])/i.test(deliverables);
}

export function newState(standardFee: number, now: string): InviteState {
  return {
    status: "PENDING", stage: "offered", offered_fee: standardFee, final_fee: null,
    counter_used: false, stepped_up: false, clarify_used: false, reminder_sent: false, replied: false, opted_out: false,
    waiting_since: now, reminder_at: null, closed_at: null, reason: "Offer sent at the standard fee",
  };
}

export function offerDraft(r: InviteRecord): Draft {
  return toCreator(r, "offer",
    `Hi ${firstName(r)},\n\nWe've been following your ${r.creator.niche ? r.creator.niche.toLowerCase() + " " : ""}content and think you'd be a great fit for Glowleaf's next launch. Your audience trusts your routine, and this is a product we're genuinely proud of.\n\n${brief(r)}\n\nWe'd like to offer you ${formatINR(r.state.offered_fee)} for this collaboration.\n\nIf you're in, just reply "yes" and we'll lock in your spot. We're finalising the creator line-up for this launch, so we'd love to hear from you soon.`);
}

function close(s: InviteState, status: InviteState["status"], now: string, reason: string, fee: number | null = null) {
  s.status = status;
  s.final_fee = status === "CONFIRMED" ? fee : null;
  s.closed_at = now;
  s.reason = reason;
}

function wait(s: InviteState, now: string) {
  s.waiting_since = now;
}

function escalationDraft(r: InviteRecord, terms: string[], replyText: string): Draft {
  const s = r.state;
  return {
    kind: "escalation",
    audience: "manager",
    subject: `ESCALATION [${r.invite.invite_id}]`,
    body:
      `${r.creator.name} (${r.creator.email}) has asked for something the brief doesn't cover:\n` +
      terms.map((t) => `  - ${t}`).join("\n") +
      `\n\nThe system has neither agreed nor refused. This is your call; reply to the creator directly in the thread "${threadSubject(r)}".\n\n` +
      `${brief(r)}\nFee currently offered to the creator: ${formatINR(s.offered_fee)}\n\n` +
      `Their message:\n"""\n${replyText.trim().slice(0, 2000)}\n"""\n\nNo further automatic emails will go to this creator for ${r.invite.invite_id}.`,
  };
}

/** Applies one creator reply. Mutates r.state and returns the emails to send. */
export type Style = "firm" | "standard";

/** Round to the nearest ₹500. */
const r500 = (n: number) => Math.round(n / 500) * 500;

/**
 * Firm negotiation ladder. The quoted fee is held on the first push; each further push
 * moves one rung: hold -> step up (halfway to max) -> final offer (max, once) -> polite no.
 * A creator who names a fee at or below what's on the table, or says yes, is confirmed.
 * Returns null for replies it doesn't handle (unclear), so the caller can clarify.
 */
function firmNegotiate(r: InviteRecord, reading: Reading, now: string): Outcome | null {
  const s = r.state;
  const max = r.creator.max_fee;
  const f = reading.fee;

  // Agreement to the quoted price (or less): confirm at what they agreed to.
  if (f !== null && f <= s.offered_fee && (reading.explicit_yes || reading.intent === "accept")) {
    close(s, "CONFIRMED", now, f === s.offered_fee ? `Agreed to the quoted ${formatINR(f)}` : `Agreed at ${formatINR(f)}`, f);
    return { drafts: [confirmDraft(r, f)], note: `Confirmed at ${f}` };
  }
  const pushing = (f !== null && f > s.offered_fee) || (reading.intent === "counter" && f === null);
  if (!pushing) return null;

  s.pushes = (s.pushes ?? 0) + 1;
  const asked = f !== null ? ` (asked ${formatINR(f)})` : "";

  // Push 1: hold the quoted fee.
  if (s.pushes === 1) {
    wait(s, now);
    s.reason = `Pushed for more${asked}; held the quoted ${formatINR(s.offered_fee)}`;
    return { drafts: [holdDraft(r)], note: `Push 1${asked}: held at ${s.offered_fee}` };
  }

  // Push 2: one increment, halfway to the max (or their ask, if lower).
  if (s.pushes === 2) {
    const step = r500((s.offered_fee + max) / 2);
    const offer = Math.min(f ?? step, step);
    if (offer > s.offered_fee && offer < max) {
      if (f !== null && f <= offer && reading.explicit_yes) {
        close(s, "CONFIRMED", now, `Agreed at ${formatINR(f)} after pushing`, f);
        return { drafts: [confirmDraft(r, f)], note: `Confirmed at ${f}` };
      }
      s.offered_fee = offer;
      s.stage = "confirm_fee";
      s.stepped_up = true;
      wait(s, now);
      s.reason = `Pushed again${asked}; one increment to ${formatINR(offer)}`;
      return { drafts: [incrementDraft(r, offer)], note: `Push 2${asked}: incremented to ${offer}` };
    }
    s.pushes = 3; // no room for a middle step; go straight to the final offer
  }

  // Push 3: final offer, at the max at most and only once.
  if (s.pushes === 3 && !s.counter_used) {
    const offer = Math.min(f ?? max, max);
    if (f !== null && f <= max && reading.explicit_yes) {
      close(s, "CONFIRMED", now, `Agreed at ${formatINR(f)} after pushing`, f);
      return { drafts: [confirmDraft(r, f)], note: `Confirmed at ${f}` };
    }
    s.counter_used = true;
    s.offered_fee = offer;
    s.stage = "countered";
    wait(s, now);
    s.reason = `Kept pushing${asked}; final offer ${formatINR(offer)}`;
    return { drafts: [counterDraft(r, offer)], note: `Push 3${asked}: final offer ${offer}` };
  }

  // Anything beyond the final offer: polite no.
  close(s, "DECLINED", now, `Still pushing${asked} after the final offer; politely declined`);
  return { drafts: [politeNo(r)], note: `Pushed past the final offer${asked}; politely declined` };
}

function holdDraft(r: InviteRecord): Draft {
  const fee = formatINR(r.state.offered_fee);
  return toCreator(r, "counter",
    `Hi ${firstName(r)},\n\nThanks for coming back to us. We've priced this campaign carefully for the scope of work, and ${fee} is our fee for it. It's a fair rate for ${r.invite.deliverables}, and we'd really like you to be part of this launch.\n\n${brief(r)}\n\nReply "yes" and we'll lock in your spot at ${fee}.`);
}

function incrementDraft(r: InviteRecord, fee: number): Draft {
  return toCreator(r, "counter",
    `Hi ${firstName(r)},\n\nWe don't usually move on our fee, but we value your work and want this to work for both of us. We can go to ${formatINR(fee)} for this launch. This is a one-time adjustment.\n\n${brief(r)}\n\nReply "yes" to confirm at ${formatINR(fee)} and we'll lock in your spot.`);
}

export function applyReply(r: InviteRecord, reading: Reading, replyText: string, now: string, style: Style = "standard"): Outcome {
  const s = r.state;
  if (s.status !== "PENDING") return { drafts: [], note: `Ignored: ${r.invite.invite_id} is already ${s.status}` };
  s.replied = true;
  const std = r.creator.standard_fee;
  const max = r.creator.max_fee;

  // 1. Opt-out: never email again.
  if (reading.intent === "opt_out") {
    s.opted_out = true;
    close(s, "DECLINED", now, "Asked not to be emailed again");
    return { drafts: [], note: "Opt-out recorded; no further emails" };
  }

  // 2. New terms outside the brief go to the manager. Neither agreed nor refused.
  const terms: string[] = [];
  if (reading.asks_exclusivity && !briefCovers(r.invite.deliverables, "exclusivity")) terms.push("Exclusivity");
  if (reading.asks_usage_rights && !briefCovers(r.invite.deliverables, "usage")) terms.push("Rights to reuse their content in ads");
  if (reading.other_terms) terms.push(`Other term: ${reading.other_terms}`);
  if (terms.length) {
    close(s, "ESCALATED", now, `Escalated to manager: ${terms.join("; ")}`);
    return {
      drafts: [
        escalationDraft(r, terms, replyText),
        toCreator(r, "holding", `Hi ${firstName(r)},\n\nThanks for getting back to us. We've passed your request to our brand manager, who will reply to you directly in this thread.`),
      ],
      note: `Escalated: ${terms.join("; ")}`,
    };
  }

  // 3. A plain no.
  if (reading.intent === "decline") {
    close(s, "DECLINED", now, "Creator declined");
    return { drafts: [toCreator(r, "thanks_decline", `Hi ${firstName(r)},\n\nThanks for letting us know, we completely understand. We'll keep you in mind for future Glowleaf launches and hope to work together soon.`)], note: "Declined by creator" };
  }

  // 4F. Firm style: hold the quoted fee, move only when the creator keeps pushing.
  if (style === "firm") {
    const out = firmNegotiate(r, reading, now);
    if (out) return out;
  }

  // 4. A fee was named.
  if (style === "standard" && reading.fee !== null) {
    const f = reading.fee;
    if (f <= max) {
      const agreed = Math.max(Math.min(f, max), 1);
      if (reading.explicit_yes || f <= s.offered_fee && reading.intent === "accept") {
        close(s, "CONFIRMED", now, f === s.offered_fee ? "Accepted the fee on the table" : `Agreed at ${formatINR(agreed)} (within approved max)`, agreed);
        return { drafts: [confirmDraft(r, agreed)], note: `Confirmed at ${agreed}` };
      }
      s.stage = "confirm_fee";
      s.offered_fee = agreed;
      wait(s, now);
      s.reason = `Agreed to ${formatINR(agreed)}; waiting for the creator's yes`;
      return {
        drafts: [toCreator(r, "agree_fee", `Hi ${firstName(r)},\n\nThanks for being upfront with us. We'd really like you on this launch, so we can make ${formatINR(agreed)} work.\n\n${brief(r)}\n\nReply "yes" to confirm at ${formatINR(agreed)} and we'll lock in your spot and send the product details.`)],
        note: `Fee ${agreed} is within max; asked creator to confirm`,
      };
    }
    // Above the approved max.
    if (!s.counter_used) {
      s.counter_used = true;
      s.stage = "countered";
      s.offered_fee = max;
      wait(s, now);
      s.reason = `Asked ${formatINR(f)}; came back once with the max ${formatINR(max)}`;
      return {
        drafts: [counterDraft(r, max)],
        note: `Asked ${f} > max ${max}; countered once at max`,
      };
    }
    close(s, "DECLINED", now, `Still asked ${formatINR(f)} after the max ${formatINR(max)} was offered; politely declined`);
    return { drafts: [politeNo(r)], note: `Asked ${f} again after the counter; politely declined` };
  }

  // 5. Wants more money but names no number. First a step up (halfway to the max),
  // then, if they push again, the final offer at the max. Never above the max.
  if (style === "standard" && reading.intent === "counter") {
    if (s.offered_fee < max && !s.counter_used) {
      const step = Math.round((s.offered_fee + max) / 2 / 500) * 500;
      if (!s.stepped_up && step > s.offered_fee && step < max) {
        s.stepped_up = true;
        s.offered_fee = step;
        wait(s, now);
        s.reason = `Asked for more without a number; stepped up to ${formatINR(step)}`;
        return {
          drafts: [toCreator(r, "counter", `Hi ${firstName(r)},\n\nWe hear you, and we want this to work well for you too. We can raise our offer to ${formatINR(step)} for this collaboration.\n\n${brief(r)}\n\nReply "yes" to confirm at ${formatINR(step)} and we'll lock in your spot.`)],
          note: `Asked for more without a number; stepped up to ${step}`,
        };
      }
      s.counter_used = true;
      s.stage = "countered";
      s.offered_fee = max;
      wait(s, now);
      s.reason = `Asked for more; came back once with the final offer ${formatINR(max)}`;
      return { drafts: [counterDraft(r, max)], note: "Asked for more again; final offer at max" };
    }
    close(s, "DECLINED", now, "Wanted more than the approved max; politely declined");
    return { drafts: [politeNo(r)], note: "Wanted more than max; politely declined" };
  }

  // 6. A clear yes with no new number: yes to the fee on the table.
  if (reading.intent === "accept" && reading.explicit_yes) {
    close(s, "CONFIRMED", now, s.offered_fee === std ? "Accepted the standard fee" : `Accepted ${formatINR(s.offered_fee)}`, s.offered_fee);
    return { drafts: [confirmDraft(r, s.offered_fee)], note: `Confirmed at ${s.offered_fee}` };
  }

  // 7. Unclear: ask once, then treat as a no.
  if (!s.clarify_used) {
    s.clarify_used = true;
    s.stage = "clarifying";
    wait(s, now);
    s.reason = "Reply was unclear; asked once for clarification";
    return {
      drafts: [toCreator(r, "clarify", `Hi ${firstName(r)},\n\nThanks for your reply! Just so we get this right: would you like to go ahead with the collaboration at ${formatINR(s.offered_fee)}?\n\nA quick "yes" confirms your spot, or "no" if it doesn't suit you this time.`)],
      note: "Unclear; asked once for clarification",
    };
  }
  close(s, "DECLINED", now, "Still unclear after one clarification; treated as a no");
  return { drafts: [toCreator(r, "thanks_decline", `Hi ${firstName(r)},\n\nThanks for your time. We'll close this one for now, and we'd be glad to reach out again for a future Glowleaf launch.`)], note: "Still unclear after clarification; treated as no" };
}

function confirmDraft(r: InviteRecord, fee: number): Draft {
  return toCreator(r, "confirmation", `Hi ${firstName(r)},\n\nWonderful, welcome on board! You're confirmed for ${r.invite.campaign} at ${formatINR(fee)}.\n\n${brief(r)}\n\nOur team will be in touch shortly with the product and posting details. We're excited to see what you create.`);
}

function counterDraft(r: InviteRecord, fee: number): Draft {
  return toCreator(r, "counter",
    `Hi ${firstName(r)},\n\nWe've reviewed this with the team and stretched as far as we can: ${formatINR(fee)}. That is our final offer for this launch, and it won't move further.\n\n${brief(r)}\n\nIt's a strong fit for your audience, and creators who work well with us on launches like this are the ones we come back to. Reply "yes" to confirm at ${formatINR(fee)}.`);
}

function politeNo(r: InviteRecord): Draft {
  return toCreator(r, "decline", `Hi ${firstName(r)},\n\nThank you for being open with us. We aren't able to go beyond our final offer for this launch, so we'll have to pass on this one. We genuinely enjoyed the conversation and would love to work with you on a future Glowleaf campaign.`);
}

/** Time-based steps: one reminder, then NO_RESPONSE; the deadline closes everything still open. */
export function applyTick(c: Campaign, r: InviteRecord, now: string): Outcome {
  const s = r.state;
  if (s.status !== "PENDING") return { drafts: [], note: "" };
  const t = Date.parse(now);
  const min = (iso: string) => (t - Date.parse(iso)) / 60000;
  if (min(c.created_at) >= c.timing.deadline_min) {
    if (s.pending_approval) {
      s.pending_approval = null;
      close(s, "ESCALATED", now, "Deadline reached while a move was waiting for manager approval");
      return { drafts: [], note: "Deadline reached with an approval pending; marked ESCALATED" };
    }
    close(s, "NO_RESPONSE", now, "No reply by the 2-hour deadline");
    return { drafts: [], note: "Deadline reached; marked NO_RESPONSE" };
  }
  // The creator is waiting on us, not the other way round.
  if (s.pending_approval) return { drafts: [], note: "" };
  if (!s.reminder_sent && min(s.waiting_since) >= c.timing.reminder_after_min) {
    s.reminder_sent = true;
    s.reminder_at = now;
    s.reason = "No reply; one reminder sent";
    return {
      drafts: [toCreator(r, "reminder", `Hi ${firstName(r)},\n\nJust following up on our note. We'd still love to have you on this launch at ${formatINR(s.offered_fee)}.\n\n${brief(r)}\n\nWe're finalising the line-up shortly, so a quick "yes" or "no" would really help.`)],
      note: "Reminder sent",
    };
  }
  if (s.reminder_sent && s.reminder_at && min(s.reminder_at) >= c.timing.no_response_after_min && min(s.waiting_since) >= c.timing.no_response_after_min) {
    close(s, "NO_RESPONSE", now, "No reply after one reminder");
    return { drafts: [], note: "No reply after reminder; marked NO_RESPONSE" };
  }
  return { drafts: [], note: "" };
}

function naturalId(a: string, b: string) {
  return a.localeCompare(b, undefined, { numeric: true, sensitivity: "base" });
}

/** One line per invitation: "INV-001 | CONFIRMED | 12000". */
export function summaryLines(invites: InviteRecord[]): string[] {
  return [...invites]
    .sort((a, b) => naturalId(a.invite.invite_id, b.invite.invite_id))
    .map((r) => `${r.invite.invite_id} | ${r.state.status} | ${r.state.status === "CONFIRMED" && r.state.final_fee !== null ? Math.round(r.state.final_fee) : "-"}`);
}

export function allClosed(c: Campaign): boolean {
  return c.invites.every((r) => r.state.status !== "PENDING");
}
