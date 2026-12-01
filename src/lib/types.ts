export type Creator = {
  creator_id: string;
  name: string;
  email: string;
  niche: string;
  standard_fee: number;
  max_fee: number;
};

export type Invitation = {
  invite_id: string;
  creator_id: string;
  campaign: string;
  deliverables: string;
  post_deadline: string;
  manager_email: string;
};

export type FinalStatus = "CONFIRMED" | "DECLINED" | "NO_RESPONSE" | "ESCALATED";
export type Status = "PENDING" | FinalStatus;

/** Where the negotiation stands while it is still open. */
export type Stage =
  | "offered" // standard fee offered, waiting
  | "confirm_fee" // we agreed to a fee the creator asked for (<= max), waiting for their yes
  | "countered" // we came back once with the max, waiting
  | "clarifying"; // we asked once what they meant, waiting

export type InviteState = {
  status: Status;
  stage: Stage;
  /** The fee currently on the table, decided by code. */
  offered_fee: number;
  final_fee: number | null;
  counter_used: boolean;
  /** A vague "more please" got one step-up offer below the max. */
  stepped_up?: boolean;
  /** When the manager last sent a follow-up to a NO_RESPONSE creator (their reply reopens the invite). */
  nudged_at?: string | null;
  /** Firm style: how many times the creator has pushed for more. */
  pushes?: number;
  /** Firm style: a tough move drafted by the engine, held until the brand manager approves it. */
  pending_approval?: PendingApproval | null;
  clarify_used: boolean;
  reminder_sent: boolean;
  replied: boolean;
  opted_out: boolean;
  /** When we last sent this creator something we are waiting on (ISO). */
  waiting_since: string;
  reminder_at: string | null;
  closed_at: string | null;
  reason: string;
};

export type PendingApproval = {
  id: string;
  created_at: string;
  /** Plain-English summary for the manager, e.g. "Raise the fee to ₹12,000". */
  proposal: string;
  /** The state the invite moves to if approved. */
  next_state: InviteState;
  /** Emails that go out if approved. */
  drafts: { kind: EmailKind; audience: "creator" | "manager"; subject: string; body: string }[];
  note: string;
};

export type Intent = "accept" | "counter" | "decline" | "unclear" | "opt_out";

export type Reading = {
  intent: Intent;
  /** A fee the creator names, in rupees. */
  fee: number | null;
  /** True when the creator clearly says yes (to the fee they name, or the one on the table). */
  explicit_yes: boolean;
  asks_exclusivity: boolean;
  asks_usage_rights: boolean;
  /** Another new term outside the brief (e.g. advance payment, different deliverables). */
  other_terms: string | null;
  source: "gemini" | "rules";
};

export type EmailKind =
  | "offer"
  | "agree_fee"
  | "counter"
  | "confirmation"
  | "decline"
  | "thanks_decline"
  | "clarify"
  | "reminder"
  | "holding"
  | "escalation"
  | "summary"
  | "approval_request"
  | "file_error";

export type EmailRecord = {
  id: string;
  at: string;
  direction: "out" | "in";
  kind: EmailKind | "reply";
  invite_id: string | null;
  to: string;
  from: string;
  subject: string;
  body: string;
  /** sent | logged (no email provider) | skipped (reserved/test domain) | failed: ... | received */
  delivery: string;
  reading?: Reading;
};

export type InviteRecord = {
  invite: Invitation;
  creator: Creator;
  state: InviteState;
};

export type Campaign = {
  id: string;
  created_at: string;
  file_name: string;
  /** Times in minutes, kept on the campaign so tests can shorten them. */
  timing: { reminder_after_min: number; no_response_after_min: number; deadline_min: number };
  /** firm: hold the quoted fee, move only when pushed. standard: agree any ask up to the max. */
  style?: "firm" | "standard";
  invites: InviteRecord[];
  emails: EmailRecord[];
  summary: { sent_at: string; text: string } | null;
};

export type ValidationIssue = { sheet?: string; row?: number; field?: string; message: string };
