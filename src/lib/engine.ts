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
    counter_used: false, clarify_used: false, reminder_sent: false, replied: false, opted_out: false,
    waiting_since: now, reminder_at: null, closed_at: null, reason: "Offer sent at the standard fee",
  };
}

export function offerDraft(r: InviteRecord): Draft {
  return toCreator(r, "offer",
    `Hi ${firstName(r)},\n\nWe'd love to work with you on Glowleaf's upcoming campaign.\n\n${brief(r)}\n\nOur fee for this is ${formatINR(r.state.offered_fee)}.\n\nCould you reply to this email to let us know if you're in? A simple "yes" confirms it.`);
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
      `${brief(r)}\nFee on the table: ${formatINR(s.offered_fee)} (standard ${formatINR(r.creator.standard_fee)}, approved max ${formatINR(r.creator.max_fee)})\n\n` +
      `Their message:\n"""\n${replyText.trim().slice(0, 2000)}\n"""\n\nNo further automatic emails will go to this creator for ${r.invite.invite_id}.`,
  };
}

/** Applies one creator reply. Mutates r.state and returns the emails to send. */
export function applyReply(r: InviteRecord, reading: Reading, replyText: string, now: string): Outcome {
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
    return { drafts: [toCreator(r, "thanks_decline", `Hi ${firstName(r)},\n\nThanks for letting us know. We hope to work together on a future campaign.`)], note: "Declined by creator" };
  }

  // 4. A fee was named.
  if (reading.fee !== null) {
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
        drafts: [toCreator(r, "agree_fee", `Hi ${firstName(r)},\n\nWe can do ${formatINR(agreed)} for this campaign.\n\n${brief(r)}\n\nPlease reply "yes" to confirm at ${formatINR(agreed)} and we'll lock it in.`)],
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
        drafts: [toCreator(r, "counter", `Hi ${firstName(r)},\n\nThank you for coming back to us. The most we can offer for this campaign is ${formatINR(max)}.\n\n${brief(r)}\n\nIf that works for you, just reply "yes" to confirm at ${formatINR(max)}.`)],
        note: `Asked ${f} > max ${max}; countered once at max`,
      };
    }
    close(s, "DECLINED", now, `Still asked ${formatINR(f)} after the max ${formatINR(max)} was offered; politely declined`);
    return { drafts: [politeNo(r)], note: `Asked ${f} again after the counter; politely declined` };
  }

  // 5. Wants more money but names no number.
  if (reading.intent === "counter") {
    if (s.offered_fee < max && !s.counter_used) {
      s.counter_used = true;
      s.stage = "countered";
      s.offered_fee = max;
      wait(s, now);
      s.reason = `Asked for more; came back once with the max ${formatINR(max)}`;
      return {
        drafts: [toCreator(r, "counter", `Hi ${firstName(r)},\n\nUnderstood. The most we can offer for this campaign is ${formatINR(max)}.\n\nIf that works for you, just reply "yes" to confirm at ${formatINR(max)}.`)],
        note: "Asked for more without a number; countered once at max",
      };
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
      drafts: [toCreator(r, "clarify", `Hi ${firstName(r)},\n\nThanks for your reply. Just to be sure we understand: would you like to go ahead at ${formatINR(s.offered_fee)}?\n\nPlease reply "yes" to confirm, or "no" if it doesn't work for you.`)],
      note: "Unclear; asked once for clarification",
    };
  }
  close(s, "DECLINED", now, "Still unclear after one clarification; treated as a no");
  return { drafts: [toCreator(r, "thanks_decline", `Hi ${firstName(r)},\n\nThanks for your time. We'll leave this campaign here and hope to work together in future.`)], note: "Still unclear after clarification; treated as no" };
}

function confirmDraft(r: InviteRecord, fee: number): Draft {
  return toCreator(r, "confirmation", `Hi ${firstName(r)},\n\nWonderful, you're confirmed for ${r.invite.campaign} at ${formatINR(fee)}.\n\n${brief(r)}\n\nOur team will be in touch with the product and posting details. Thank you!`);
}

function politeNo(r: InviteRecord): Draft {
  return toCreator(r, "decline", `Hi ${firstName(r)},\n\nThank you for considering it. ${formatINR(r.creator.max_fee)} is the most we can do for this campaign, so we'll have to pass this time. We'd love to work together on a future campaign.`);
}

/** Time-based steps: one reminder, then NO_RESPONSE; the deadline closes everything still open. */
export function applyTick(c: Campaign, r: InviteRecord, now: string): Outcome {
  const s = r.state;
  if (s.status !== "PENDING") return { drafts: [], note: "" };
  const t = Date.parse(now);
  const min = (iso: string) => (t - Date.parse(iso)) / 60000;
  if (min(c.created_at) >= c.timing.deadline_min) {
    close(s, "NO_RESPONSE", now, "No reply by the 2-hour deadline");
    return { drafts: [], note: "Deadline reached; marked NO_RESPONSE" };
  }
  if (!s.reminder_sent && min(s.waiting_since) >= c.timing.reminder_after_min) {
    s.reminder_sent = true;
    s.reminder_at = now;
    s.reason = "No reply; one reminder sent";
    return {
      drafts: [toCreator(r, "reminder", `Hi ${firstName(r)},\n\nJust a quick reminder about our message below. We'd love to have you on this campaign at ${formatINR(s.offered_fee)}.\n\n${brief(r)}\n\nA simple "yes" or "no" reply is all we need.`)],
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
