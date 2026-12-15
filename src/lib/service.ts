import { randomUUID } from "node:crypto";
import type { Campaign, EmailRecord, InviteRecord, InviteState, ValidationIssue } from "./types";
import { parseRoster } from "./roster";
import { allClosed, applyReply, applyTick, newState, offerDraft, summaryLines, type Draft } from "./engine";
import { readReply } from "./reader";
import { getMailer } from "./mailer";
import { formatINR } from "./money";
import * as store from "./store";

export const DEFAULT_TIMING = { reminder_after_min: 30, no_response_after_min: 30, deadline_min: 120 };

const FROM = () => process.env.EMAIL_FROM || "Glowleaf Partnerships <partnerships@srota.online>";

async function send(c: Campaign | null, d: Draft, to: string, inviteId: string | null, now: string): Promise<EmailRecord> {
  let delivery: string;
  const optedOutHere = !!c?.invites.some((x) => x.creator.email === to && x.state.opted_out);
  if (d.audience === "creator" && (optedOutHere || (await store.isDnc(to)))) delivery = "skipped (creator asked not to be emailed)";
  else delivery = (await getMailer()({ to, subject: d.subject, text: d.body, idempotencyKey: c ? `${c.id}:${inviteId}:${d.kind}:${now}` : undefined })).delivery;
  const rec: EmailRecord = { id: randomUUID(), at: now, direction: "out", kind: d.kind, invite_id: inviteId, to, from: FROM(), subject: d.subject, body: d.body, delivery };
  c?.emails.push(rec);
  return rec;
}

async function sendAll(c: Campaign, r: InviteRecord, drafts: Draft[], now: string) {
  for (const d of drafts) await send(c, d, d.audience === "creator" ? r.creator.email : r.invite.manager_email, r.invite.invite_id, now);
}

/** Sends the summary once every invite is closed. Each manager gets the lines for their invites. */
async function maybeSummary(c: Campaign, now: string) {
  if (c.summary || !allClosed(c)) return;
  const text = summaryLines(c.invites).join("\n");
  const byManager = new Map<string, InviteRecord[]>();
  for (const r of c.invites) byManager.set(r.invite.manager_email, [...(byManager.get(r.invite.manager_email) ?? []), r]);
  for (const [mgr, list] of byManager) {
    // Every email starts with an invite id, so the summary leads with its first one.
    const firstId = summaryLines(list)[0]?.split(" | ")[0] ?? "";
    await send(c, { kind: "summary", audience: "manager", subject: `[${firstId}] Creator outreach summary`, body: summaryLines(list).join("\n") }, mgr, firstId || null, now);
  }
  c.summary = { sent_at: now, text };
}

export type CreateResult =
  | { ok: false; issues: ValidationIssue[]; notified: EmailRecord[] }
  | { ok: true; campaign: Campaign };

export async function createCampaign(buf: ArrayBuffer | Buffer, fileName: string, opts: { now?: string; timing?: Partial<typeof DEFAULT_TIMING>; style?: "firm" | "standard" } = {}): Promise<CreateResult> {
  const now = opts.now ?? new Date().toISOString();
  const roster = await parseRoster(buf);
  if (!roster.ok) {
    const body =
      `Your creator roster "${fileName}" could not be processed, so no emails were sent to any creator.\n\nPlease fix the following and upload it again:\n` +
      roster.issues.map((i) => `  - ${i.message}`).join("\n");
    const notified: EmailRecord[] = [];
    for (const m of roster.managerEmails) notified.push(await send(null, { kind: "file_error", audience: "manager", subject: "Creator outreach: roster rejected, nothing sent", body }, m, null, now));
    return { ok: false, issues: roster.issues, notified };
  }
  const byId = new Map(roster.creators.map((x) => [x.creator_id, x]));
  const c: Campaign = {
    id: `cmp_${now.replace(/\D/g, "").slice(0, 14)}_${randomUUID().slice(0, 6)}`,
    created_at: now,
    file_name: fileName,
    timing: { ...DEFAULT_TIMING, ...opts.timing },
    // Standard (the brief's rules, fully automatic) unless firm is asked for.
    style: opts.style ?? (process.env.NEGOTIATION_STYLE === "firm" ? "firm" : "standard"),
    invites: roster.invitations.map((inv) => {
      const creator = byId.get(inv.creator_id)!;
      return { invite: inv, creator, state: newState(creator.standard_fee, now) };
    }),
    emails: [],
    summary: null,
  };
  for (const r of c.invites) {
    // Opt-outs carry across campaigns for real addresses. Reserved test addresses
    // (example.com, .test) are exempt so repeated test uploads start clean.
    if (!/@(example\.(com|org|net)|[^@]*\.(test|invalid|example))$/i.test(r.creator.email) && (await store.isDnc(r.creator.email))) {
      r.state.status = "DECLINED";
      r.state.closed_at = now;
      r.state.reason = "Creator previously asked not to be emailed; not contacted";
      continue;
    }
    await sendAll(c, r, [offerDraft(r)], now);
  }
  await maybeSummary(c, now);
  await store.insertCampaign(c);
  return { ok: true, campaign: c };
}

export type ReplyInput = { invite_id: string; text: string; from?: string; campaign_id?: string; now?: string; inbound_id?: string };
export type ReplyResult = { ok: boolean; status: number; message: string; campaign_id?: string; invite_id?: string; invite_status?: string; note?: string; reading?: unknown; sent?: EmailRecord[] };

/** Same mailbox? Ignores case, "+tag" suffixes and, for Gmail, dots in the local part. */
export function normalizeEmail(e: string): string {
  const m = e.trim().toLowerCase().replace(/^.*<([^>]+)>.*$/, "$1").match(/^([^@]+)@(.+)$/);
  if (!m) return e.trim().toLowerCase();
  let [, local, domain] = m;
  local = local.split("+")[0];
  if (domain === "gmail.com" || domain === "googlemail.com") { local = local.replace(/\./g, ""); domain = "gmail.com"; }
  return `${local}@${domain}`;
}
export const sameMailbox = (a: string, b: string) => normalizeEmail(a) === normalizeEmail(b);

/** For a reply whose subject lost the [INV-xxx] tag: the sender's newest open invite. */
export async function findOpenInviteBySender(from: string): Promise<{ campaign_id: string; invite_id: string } | null> {
  for (const c of await store.listCampaigns(50)) {
    const r = [...c.invites].reverse().find((x) => sameMailbox(x.creator.email, from) && (x.state.status === "PENDING" || (x.state.status === "NO_RESPONSE" && x.state.nudged_at)));
    if (r) return { campaign_id: c.id, invite_id: r.invite.invite_id };
  }
  return null;
}

export async function handleReply(input: ReplyInput): Promise<ReplyResult> {
  const now = input.now ?? new Date().toISOString();
  const inviteId = String(input.invite_id || "").trim();
  // Long replies (pasted threads, spam) are cut so one email can't bloat the campaign record.
  const text = String(input.text ?? "").slice(0, 20000);
  if (!inviteId) return { ok: false, status: 400, message: "invite_id is required" };
  if (!text.trim()) return { ok: false, status: 400, message: "text (the creator's reply) is required" };
  const from = input.from?.trim().toLowerCase().replace(/^.*<([^>]+)>.*$/, "$1");
  let campaignId = input.campaign_id;
  if (!campaignId) {
    // Prefer the newest campaign where this invite belongs to this sender; else the newest with the invite.
    const recent = await store.listCampaigns(100);
    const hasInvite = (c: Campaign, f?: string) => c.invites.some((r) => r.invite.invite_id.toLowerCase() === inviteId.toLowerCase() && (!f || sameMailbox(r.creator.email, f)));
    campaignId = (from && recent.find((c) => hasInvite(c, from))?.id) || recent.find((c) => hasInvite(c))?.id;
  }
  if (!campaignId) return { ok: false, status: 404, message: `No campaign has invite ${inviteId}` };
  const snap = await store.getCampaign(campaignId);
  if (!snap) return { ok: false, status: 404, message: `Campaign ${campaignId} not found` };
  const rec0 = snap.invites.find((r) => r.invite.invite_id.toLowerCase() === inviteId.toLowerCase());
  if (!rec0) return { ok: false, status: 404, message: `Invite ${inviteId} is not in campaign ${campaignId}` };
  // Sender check: the same mailbox counts (case, +tags, Gmail dots). A reply from another creator
  // in this campaign is refused; any other address is accepted, because the invite id in the
  // subject identifies the thread and testers often reply from a different inbox.
  if (from && !sameMailbox(from, rec0.creator.email)) {
    const otherCreator = snap.invites.some((x) => x.invite.invite_id !== rec0.invite.invite_id && sameMailbox(from, x.creator.email) && !sameMailbox(x.creator.email, rec0.creator.email));
    if (otherCreator) {
      return { ok: false, status: 403, message: `Reply ignored: ${from} is a different creator, not the one on ${inviteId}`, campaign_id: campaignId, invite_id: rec0.invite.invite_id, invite_status: rec0.state.status };
    }
  }
  const lastOut = [...snap.emails].reverse().find((e) => e.invite_id === rec0.invite.invite_id && e.direction === "out" && e.kind !== "escalation");
  // A NO_RESPONSE creator the manager chased again is reopened by their reply.
  const reopenable = (s: InviteRecord["state"]) => s.status === "NO_RESPONSE" && !!s.nudged_at;
  const reading = rec0.state.status === "PENDING" || reopenable(rec0.state)
    ? await readReply(text, { offeredFee: rec0.state.offered_fee, deliverables: rec0.invite.deliverables, campaign: rec0.invite.campaign, lastMessageFromBrand: lastOut?.body ?? "" })
    : null;

  const upd = await store.updateCampaign(campaignId, async (c) => {
    const r = c.invites.find((x) => x.invite.invite_id === rec0.invite.invite_id)!;
    c.emails.push({ id: randomUUID(), at: now, direction: "in", kind: "reply", invite_id: r.invite.invite_id, to: FROM(), from: r.creator.email, subject: `[${r.invite.invite_id}] reply`, body: text, delivery: "received", reading: reading ?? undefined });
    if (reading && reopenable(r.state)) r.state = { ...r.state, status: "PENDING", closed_at: null, nudged_at: null, reason: "Replied after the manager's reminder" };
    if (r.state.status !== "PENDING" || !reading) return { note: `Ignored: ${r.invite.invite_id} is already ${r.state.status}`, sent: [] as EmailRecord[], status: r.state.status };
    const before = c.emails.length;
    // A new reply supersedes any move still waiting for approval.
    r.state.pending_approval = null;
    const prev: InviteState = structuredClone(r.state);
    const out = applyReply(r, reading, text, now, c.style ?? "standard");
    if (r.state.opted_out && !/@(example\.(com|org|net)|[^@]*\.(test|invalid|example))$/i.test(r.creator.email)) await store.addDnc(r.creator.email);
    const tough = c.style === "firm" ? toughMove(prev, r, out.drafts) : null;
    if (tough) {
      // Hold the move: keep the previous state, park the drafted emails, ask the manager.
      const next = structuredClone(r.state);
      r.state = prev;
      r.state.pending_approval = { id: randomUUID(), created_at: now, proposal: tough, next_state: next, drafts: out.drafts, note: out.note };
      r.state.reason = `Waiting for your approval: ${tough}`;
      await send(c, approvalRequestDraft(c, r, tough, text, out.drafts), r.invite.manager_email, r.invite.invite_id, now);
      return { note: `Held for manager approval: ${tough}`, sent: c.emails.slice(before), status: "PENDING (awaiting approval)" };
    }
    await sendAll(c, r, out.drafts, now);
    await maybeSummary(c, now);
    return { note: out.note, sent: c.emails.slice(before), status: r.state.status };
  });
  if (!upd) return { ok: false, status: 404, message: "Campaign disappeared" };
  return { ok: true, status: 200, message: upd.result.note, campaign_id: campaignId, invite_id: rec0.invite.invite_id, invite_status: upd.result.status, note: upd.result.note, reading, sent: upd.result.sent };
}

/**
 * Firm mode: which moves need the brand manager's approval before anything is sent.
 * Anything that raises the fee, confirms above the quoted fee, or turns a creator down
 * after negotiating. Holding firm, quoted-fee confirmations and clarifications go straight out.
 */
function toughMove(prev: InviteState, r: InviteRecord, drafts: Draft[]): string | null {
  const s = r.state;
  const fmt = formatINR;
  // A yes to a fee already on the table (quoted, or approved earlier) needs no second approval.
  if (s.status === "CONFIRMED" && (s.final_fee ?? 0) > prev.offered_fee) return `Confirm the deal at ${fmt(s.final_fee!)} (on the table: ${fmt(prev.offered_fee)})`;
  if (s.status === "PENDING" && s.offered_fee > prev.offered_fee) return s.counter_used && !prev.counter_used ? `Send the final offer of ${fmt(s.offered_fee)}` : `Raise the offer to ${fmt(s.offered_fee)}`;
  if (s.status === "DECLINED" && drafts.some((d) => d.kind === "decline")) return "Politely decline (creator is still pushing after the final offer)";
  return null;
}

function appUrl(c: Campaign): string {
  const base = process.env.PUBLIC_BASE_URL || (process.env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}` : "");
  return `${base}/campaigns/${c.id}/approvals`;
}

function approvalRequestDraft(c: Campaign, r: InviteRecord, proposal: string, replyText: string, drafts: Draft[]): Draft {
  const creatorDraft = drafts.find((d) => d.audience === "creator");
  return {
    kind: "approval_request",
    audience: "manager",
    subject: `APPROVAL NEEDED [${r.invite.invite_id}]`,
    body:
      `${r.creator.name} is negotiating hard on ${r.invite.campaign}. Nothing has been sent to them yet.\n\n` +
      `Proposed next step: ${proposal}\n\nTheir latest message:\n"""\n${replyText.trim().slice(0, 1500)}\n"""\n\n` +
      (creatorDraft ? `Email that will go to them if you approve:\n---\n${creatorDraft.body}\n---\n\n` : "") +
      `Approve or reject it here: ${appUrl(c)}\nIf you reject, the system steps back and you handle ${r.invite.invite_id} yourself.`,
  };
}

/** The brand manager approves or rejects a held move. */
export async function decideApproval(input: { campaign_id: string; invite_id: string; decision: string; now?: string }): Promise<{ ok: boolean; status: number; message: string; invite_status?: string; sent?: EmailRecord[] }> {
  const now = input.now ?? new Date().toISOString();
  const decision = String(input.decision || "").toLowerCase();
  if (!["approve", "reject"].includes(decision)) return { ok: false, status: 400, message: 'decision must be "approve" or "reject"' };
  if (!input.campaign_id || !input.invite_id) return { ok: false, status: 400, message: "campaign_id and invite_id are required" };
  const upd = await store.updateCampaign(input.campaign_id, async (c) => {
    const r = c.invites.find((x) => x.invite.invite_id.toLowerCase() === input.invite_id.toLowerCase());
    if (!r) return { ok: false, status: 404, message: `Invite ${input.invite_id} not found` };
    const p = r.state.pending_approval;
    if (!p) return { ok: false, status: 409, message: `${r.invite.invite_id} has nothing waiting for approval` };
    const before = c.emails.length;
    if (decision === "approve") {
      r.state = { ...p.next_state, pending_approval: null, waiting_since: now };
      if (r.state.status !== "PENDING") r.state.closed_at = now;
      r.state.reason = `${r.state.reason} (approved by manager)`;
      await sendAll(c, r, p.drafts, now);
    } else {
      r.state = { ...r.state, pending_approval: null, status: "ESCALATED", closed_at: now, reason: `Manager rejected "${p.proposal}" and is handling this creator directly` };
    }
    await maybeSummary(c, now);
    return { ok: true, status: 200, message: decision === "approve" ? `Approved: ${p.proposal}` : `Rejected: ${p.proposal}; marked ESCALATED`, invite_status: r.state.status, sent: c.emails.slice(before) };
  });
  if (!upd) return { ok: false, status: 404, message: `Campaign ${input.campaign_id} not found` };
  return upd.result;
}

/**
 * The brand manager resolves an ESCALATED creator herself.
 * confirm: deal at a fee (never above the approved max) · decline: polite no ·
 * message: send her own note, keep it escalated · resume: hand back to the automatic flow.
 */
export async function resolveEscalation(input: { campaign_id: string; invite_id: string; action: string; fee?: number; message?: string; now?: string }): Promise<{ ok: boolean; status: number; message: string; invite_status?: string; sent?: EmailRecord[] }> {
  const now = input.now ?? new Date().toISOString();
  const action = String(input.action || "").toLowerCase();
  if (!["confirm", "decline", "message", "resume", "remind"].includes(action)) return { ok: false, status: 400, message: 'action must be "confirm", "decline", "message", "resume" or "remind"' };
  if (!input.campaign_id || !input.invite_id) return { ok: false, status: 400, message: "campaign_id and invite_id are required" };
  const note = (input.message ?? "").trim().slice(0, 3000);
  if (action === "message" && !note) return { ok: false, status: 400, message: "message text is required" };
  const upd = await store.updateCampaign(input.campaign_id, async (c) => {
    const r = c.invites.find((x) => x.invite.invite_id.toLowerCase() === input.invite_id.toLowerCase());
    if (!r) return { ok: false, status: 404, message: `Invite ${input.invite_id} not found` };
    if (action === "remind") {
      // Manager-triggered follow-up to a creator who never replied. Status stays NO_RESPONSE until they answer.
      if (r.state.status !== "NO_RESPONSE") return { ok: false, status: 409, message: `${r.invite.invite_id} is ${r.state.status}, not NO_RESPONSE` };
      if (r.state.opted_out || (await store.isDnc(r.creator.email))) return { ok: false, status: 409, message: `${r.invite.invite_id} asked not to be emailed` };
      const first = (r.creator.name || "there").split(/\s+/)[0];
      const fee = formatINR(r.state.offered_fee);
      const before = c.emails.length;
      await send(c, {
        kind: "reminder", audience: "creator", subject: `[${r.invite.invite_id}] Glowleaf collaboration: ${r.invite.campaign}`,
        body: `Hi ${first},\n\nWe didn't want you to miss this. We'd still love to have you on ${r.invite.campaign} at ${fee}.${note ? `\n\n${note}` : ""}\n\nCampaign: ${r.invite.campaign}\nDeliverables: ${r.invite.deliverables}\nPost by: ${r.invite.post_deadline}\n\nJust reply "yes" to lock in your spot, or "no" if it doesn't suit you this time.\n\nWarm regards,\nGlowleaf Partnerships\nGlowleaf Skincare, Mumbai`,
      }, r.creator.email, r.invite.invite_id, now);
      r.state.nudged_at = now;
      r.state.reason = "No response; manager sent a follow-up reminder";
      return { ok: true, status: 200, message: "Reminder sent", invite_status: r.state.status, sent: c.emails.slice(before) };
    }
    if (r.state.status !== "ESCALATED") return { ok: false, status: 409, message: `${r.invite.invite_id} is ${r.state.status}, not ESCALATED` };
    if (r.state.opted_out) return { ok: false, status: 409, message: `${r.invite.invite_id} asked not to be emailed` };
    const first = (r.creator.name || "there").split(/\s+/)[0];
    const subject = `[${r.invite.invite_id}] Glowleaf collaboration: ${r.invite.campaign}`;
    const sign = "\n\nWarm regards,\nGlowleaf Partnerships\nGlowleaf Skincare, Mumbai";
    const brief = `Campaign: ${r.invite.campaign}\nDeliverables: ${r.invite.deliverables}\nPost by: ${r.invite.post_deadline}`;
    const extra = note ? `\n\n${note}` : "";
    const before = c.emails.length;
    let msg = "";
    if (action === "confirm") {
      const fee = Math.round(Number(input.fee ?? r.state.offered_fee));
      if (!Number.isFinite(fee) || fee <= 0) return { ok: false, status: 400, message: "fee must be a positive number" };
      if (fee > r.creator.max_fee) return { ok: false, status: 400, message: `fee ${formatINR(fee)} is above the approved max ${formatINR(r.creator.max_fee)}` };
      r.state = { ...r.state, status: "CONFIRMED", final_fee: fee, offered_fee: fee, closed_at: now, reason: `Confirmed by the manager at ${formatINR(fee)}` };
      await send(c, { kind: "confirmation", audience: "creator", subject, body: `Hi ${first},\n\nGreat news: you're confirmed for ${r.invite.campaign} at ${formatINR(fee)}.${extra}\n\n${brief}\n\nOur team will be in touch shortly with the product and posting details.${sign}` }, r.creator.email, r.invite.invite_id, now);
      msg = `Confirmed at ${fee}`;
    } else if (action === "decline") {
      r.state = { ...r.state, status: "DECLINED", final_fee: null, closed_at: now, reason: "Declined by the manager" };
      await send(c, { kind: "decline", audience: "creator", subject, body: `Hi ${first},\n\nThank you for your time and for being open with us. We won't be able to go ahead on these terms for this launch.${extra}\n\nWe'd love to work with you on a future Glowleaf campaign.${sign}` }, r.creator.email, r.invite.invite_id, now);
      msg = "Declined";
    } else if (action === "message") {
      await send(c, { kind: "holding", audience: "creator", subject, body: `Hi ${first},\n\n${note}${sign}` }, r.creator.email, r.invite.invite_id, now);
      r.state.reason = "Manager is handling this creator directly (message sent)";
      msg = "Message sent; still with you";
    } else {
      if (c.summary) return { ok: false, status: 409, message: "The campaign is closed (summary sent), so it can't go back to automation. Confirm or decline instead." };
      r.state = { ...r.state, status: "PENDING", closed_at: null, waiting_since: now, pending_approval: null, reason: "Handed back to automation by the manager" };
      if (note) await send(c, { kind: "holding", audience: "creator", subject, body: `Hi ${first},\n\n${note}${sign}` }, r.creator.email, r.invite.invite_id, now);
      msg = "Handed back to automation";
    }
    await maybeSummary(c, now);
    return { ok: true, status: 200, message: msg, invite_status: r.state.status, sent: c.emails.slice(before) };
  });
  if (!upd) return { ok: false, status: 404, message: `Campaign ${input.campaign_id} not found` };
  return upd.result;
}

/** Runs reminders, no-response marking, the deadline and the summary for open campaigns. */
export async function tick(opts: { campaign_id?: string; now?: string } = {}): Promise<{ campaign_id: string; changes: string[]; summary_sent: boolean }[]> {
  const now = opts.now ?? new Date().toISOString();
  const ids = opts.campaign_id ? [opts.campaign_id] : await store.openCampaignIds();
  const results = [];
  for (const id of ids) {
    const upd = await store.updateCampaign(id, async (c) => {
      const changes: string[] = [];
      if (c.summary) return { changes, summary_sent: false };
      for (const r of c.invites) {
        const out = applyTick(c, r, now);
        if (out.note) changes.push(`${r.invite.invite_id}: ${out.note}`);
        await sendAll(c, r, out.drafts, now);
      }
      const had = !!c.summary;
      await maybeSummary(c, now);
      return { changes, summary_sent: !had && !!c.summary };
    });
    if (upd) results.push({ campaign_id: id, ...upd.result });
  }
  return results;
}

/** Public view of a campaign for the API and UI. */
export function view(c: Campaign) {
  const confirmed = c.invites.filter((r) => r.state.status === "CONFIRMED");
  const aboveMax = confirmed.filter((r) => (r.state.final_fee ?? 0) > r.creator.max_fee).length;
  const first = Date.parse(c.created_at);
  return {
    campaign_id: c.id,
    created_at: c.created_at,
    file_name: c.file_name,
    timing: c.timing,
    negotiation: c.style ?? "standard",
    all_closed: allClosed(c),
    summary_lines: summaryLines(c.invites),
    summary_sent_at: c.summary?.sent_at ?? null,
    metrics: {
      invites: c.invites.length,
      confirmed: confirmed.length,
      declined: c.invites.filter((r) => r.state.status === "DECLINED").length,
      no_response: c.invites.filter((r) => r.state.status === "NO_RESPONSE").length,
      escalated: c.invites.filter((r) => r.state.status === "ESCALATED").length,
      pending: c.invites.filter((r) => r.state.status === "PENDING").length,
      awaiting_approval: c.invites.filter((r) => r.state.pending_approval).length,
      deals_above_max: aboveMax,
      spend_confirmed: confirmed.reduce((s, r) => s + (r.state.final_fee ?? 0), 0),
      minutes_to_summary: c.summary ? Math.round((Date.parse(c.summary.sent_at) - first) / 60000) : null,
    },
    invites: c.invites.map((r) => ({
      invite_id: r.invite.invite_id,
      creator_id: r.creator.creator_id,
      creator_name: r.creator.name,
      creator_email: r.creator.email,
      campaign: r.invite.campaign,
      deliverables: r.invite.deliverables,
      post_deadline: r.invite.post_deadline,
      manager_email: r.invite.manager_email,
      standard_fee: r.creator.standard_fee,
      max_fee: r.creator.max_fee,
      status: r.state.status,
      fee: r.state.final_fee,
      offered_fee: r.state.offered_fee,
      stage: r.state.stage,
      reason: r.state.reason,
      counter_used: r.state.counter_used,
      clarify_used: r.state.clarify_used,
      reminder_sent: r.state.reminder_sent,
      nudged_at: r.state.nudged_at ?? null,
      approval: r.state.pending_approval
        ? { proposal: r.state.pending_approval.proposal, created_at: r.state.pending_approval.created_at, email_preview: r.state.pending_approval.drafts.find((d) => d.audience === "creator")?.body ?? null }
        : null,
    })),
    emails: c.emails,
  };
}
