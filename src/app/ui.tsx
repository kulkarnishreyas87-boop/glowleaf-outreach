"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";

export type Invite = {
  invite_id: string; creator_name: string; creator_email: string; campaign: string; deliverables: string;
  post_deadline: string; manager_email: string; standard_fee: number; max_fee: number; status: string;
  fee: number | null; offered_fee: number; reason: string; counter_used: boolean; clarify_used: boolean; reminder_sent: boolean;
  approval: { proposal: string; created_at: string; email_preview: string | null } | null;
  nudged_at?: string | null;
};
export type Email = { id: string; at: string; direction: "in" | "out"; kind: string; invite_id: string | null; to: string; from: string; subject: string; body: string; delivery: string; reading?: { intent: string; fee: number | null; source: string } };
export type View = {
  ok: true; campaign_id: string; created_at: string; file_name: string; all_closed: boolean; summary_lines: string[]; summary_sent_at: string | null;
  negotiation?: string; timing: { reminder_after_min: number; no_response_after_min: number; deadline_min: number };
  metrics: Record<string, number | null>; invites: Invite[]; emails: Email[];
};
export type Recent = { campaign_id: string; created_at: string; file_name: string; metrics: Record<string, number>; all_closed: boolean };

export const inr = (n: number | null | undefined) => {
  if (n === null || n === undefined) return "-";
  const s = String(Math.round(n)), l = s.slice(-3), r = s.slice(0, -3).replace(/\B(?=(\d{2})+(?!\d))/g, ",");
  return "₹" + (r ? r + "," + l : l);
};
export const STATUS = [
  { key: "CONFIRMED", label: "Confirmed", color: "var(--ok)", metric: "confirmed" },
  { key: "PENDING", label: "In negotiation", color: "var(--info)", metric: "pending" },
  { key: "ESCALATED", label: "Escalated to you", color: "var(--esc)", metric: "escalated" },
  { key: "DECLINED", label: "Declined", color: "var(--bad)", metric: "declined" },
  { key: "NO_RESPONSE", label: "No response", color: "var(--idle)", metric: "no_response" },
] as const;
const AVATAR = ["#12a37a", "#0e7c8f", "#6d5ae6", "#e0761a", "#d6457a", "#2f7fe0", "#8a5cf0", "#159a9c"];
export const initials = (n: string) => n.split(/\s+/).map((p) => p[0]).slice(0, 2).join("").toUpperCase();
export const colorFor = (s: string) => AVATAR[[...s].reduce((a, c) => a + c.charCodeAt(0), 0) % AVATAR.length];
export const when = (iso: string) => new Date(iso).toLocaleString([], { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

/* ---------- toast ---------- */
let toastSet: ((t: string) => void) | null = null;
export const say = (t: string) => toastSet?.(t);
function Toast() {
  const [t, setT] = useState("");
  useEffect(() => { toastSet = (x) => { setT(x); setTimeout(() => setT(""), 5000); }; return () => { toastSet = null; }; }, []);
  return t ? <div className="toast" role="status">{t}</div> : null;
}

/* ---------- shell: top bar with Back / Home and module navigation ---------- */
export function Shell({ children, crumbs }: { children: React.ReactNode; crumbs?: React.ReactNode }) {
  const router = useRouter();
  const path = usePathname();
  const back = () => (window.history.length > 1 ? router.back() : router.push("/"));
  const nav = [
    { href: "/", label: "Dashboard", icon: "▦" },
    { href: "/upload", label: "New campaign", icon: "⬆" },
    { href: "/campaigns", label: "Campaigns", icon: "☰" },
  ];
  const active = (h: string) => (h === "/" ? path === "/" : path.startsWith(h));
  return (
    <>
      <header className="topbar">
        <div className="topbar-in">
          <Link className="logo" href="/" aria-label="Glowleaf home">
            <span className="logo-mark">✿</span>
            <span>Glowleaf<small>Creator Outreach</small></span>
          </Link>
          <div className="nav-btns">
            <button className="btn btn-ghost btn-sm" onClick={back} aria-label="Go back">← Back</button>
            <Link className="btn btn-ghost btn-sm" href="/" aria-label="Go to home">⌂ Home</Link>
          </div>
          <nav className="mainnav" aria-label="Modules">
            {nav.map((n) => <Link key={n.href} href={n.href} className={active(n.href) ? "on" : ""}><span>{n.icon}</span>{n.label}</Link>)}
          </nav>
          <div className="spacer" />
          <a className="btn btn-ghost btn-sm tpl" href="/samples/glowleaf_template.xlsx" download>⬇ Template</a>
        </div>
      </header>
      <main className="wrap">
        {crumbs && <div className="crumbs mb">{crumbs}</div>}
        {children}
      </main>
      <footer className="foot">
        API: <code>POST /api/campaigns</code> · <code>POST /api/reply</code> · <code>POST /api/approve</code> · <code>POST /api/tick</code> · <code>GET /api/campaigns/:id</code> · <code>GET /api/campaigns/:id/summary</code> · <a href="/api/health">health</a>
      </footer>
      <Toast />
    </>
  );
}

/* ---------- small pieces ---------- */
export function Kpi({ icon, value, label, color, href }: { icon: string; value: React.ReactNode; label: string; color: string; href?: string }) {
  const inner = <><div className="ic">{icon}</div><b>{value}</b><span>{label}{href ? " →" : ""}</span></>;
  return href
    ? <Link href={href} className="kpi kpi-link" style={{ ["--c" as string]: color }} aria-label={`${label}: open`}>{inner}</Link>
    : <div className="kpi" style={{ ["--c" as string]: color }}>{inner}</div>;
}

export function Donut({ parts, total, center }: { parts: { value: number; color: string }[]; total: number; center: string }) {
  const r = 52, c = 2 * Math.PI * r;
  let acc = 0;
  return (
    <svg width="140" height="140" viewBox="0 0 140 140" role="img" aria-label="Status breakdown">
      <circle cx="70" cy="70" r={r} fill="none" stroke="var(--surface-2)" strokeWidth="16" />
      {total > 0 && parts.filter((p) => p.value > 0).map((p, i) => {
        const len = (p.value / total) * c;
        const el = <circle key={i} cx="70" cy="70" r={r} fill="none" stroke={p.color} strokeWidth="16" strokeDasharray={`${len} ${c - len}`} strokeDashoffset={-acc} transform="rotate(-90 70 70)" />;
        acc += len;
        return el;
      })}
      <text x="70" y="66" textAnchor="middle" fontSize="24" fontWeight="700" fill="var(--fg)">{center}</text>
      <text x="70" y="86" textAnchor="middle" fontSize="11" fill="var(--muted)">accounted for</text>
    </svg>
  );
}

export function StatusBar({ m }: { m: Record<string, number | null> }) {
  const tot = (m.invites as number) || 1;
  return <div className="bar">{STATUS.map((s) => <div key={s.key} style={{ width: `${(((m[s.metric] as number) || 0) / tot) * 100}%`, background: s.color }} />)}</div>;
}

export function CampaignCard({ c, onOpen }: { c: Recent; onOpen: () => void }) {
  return (
    <div className="card camp-card" onClick={onOpen} role="button" tabIndex={0} onKeyDown={(e) => { if (e.key === "Enter") onOpen(); }}>
      <div className="row" style={{ justifyContent: "space-between" }}>
        <b className="small">{c.file_name}</b>
        {c.metrics.awaiting_approval ? <span className="pill APPROVAL">{c.metrics.awaiting_approval} to approve</span> : <span className={`pill ${c.all_closed ? "CONFIRMED" : "PENDING"}`}>{c.all_closed ? "Done" : "Live"}</span>}
      </div>
      <div className="small muted">{when(c.created_at)} · {c.metrics.invites} creators</div>
      <div style={{ marginTop: 10 }}><StatusBar m={c.metrics} /></div>
      <div className="small" style={{ marginTop: 8 }}><b>{c.metrics.confirmed}</b> confirmed · <b>{inr(c.metrics.spend_confirmed)}</b></div>
    </div>
  );
}

export function useRecent() {
  const [recent, setRecent] = useState<Recent[] | null>(null);
  useEffect(() => {
    fetch("/api/campaigns", { cache: "no-store" }).then((r) => r.json()).then((j) => setRecent(j?.ok ? j.campaigns : [])).catch(() => setRecent([]));
  }, []);
  return recent;
}

/** Loads one campaign and refreshes it every 20 s until its summary is sent. */
export function useCampaign(id: string) {
  const [view, setView] = useState<View | null>(null);
  const [missing, setMissing] = useState(false);
  const [busy, setBusy] = useState(false);
  const load = useCallback(async () => {
    const j = await fetch(`/api/campaigns/${encodeURIComponent(id)}`, { cache: "no-store" }).then((r) => r.json()).catch(() => null);
    if (j?.ok) { setView(j); setMissing(false); } else setMissing(true);
  }, [id]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    if (!view || view.summary_sent_at) return;
    const t = setInterval(load, 20000);
    return () => clearInterval(t);
  }, [view, load]);
  const post = useCallback(async (path: string, body: object) => {
    setBusy(true);
    try {
      const j = await fetch(path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ campaign_id: id, ...body }) }).then((r) => r.json());
      await load();
      return j;
    } finally { setBusy(false); }
  }, [id, load]);
  const counts = useMemo(() => {
    const o: Record<string, number> = {};
    for (const i of view?.invites ?? []) o[i.status] = (o[i.status] ?? 0) + 1;
    return o;
  }, [view]);
  return { view, missing, busy, load, post, counts };
}

/** Header + module tabs shared by the campaign pages. */
export function CampaignHeader({ v, busy, onJump }: { v: View; busy: boolean; onJump: (m: number) => void }) {
  const path = usePathname();
  const base = `/campaigns/${v.campaign_id}`;
  const approvals = v.invites.filter((r) => r.approval).length;
  const escalatedN = v.invites.filter((r) => r.status === "ESCALATED").length;
  const tabs = [
    { href: base, label: "Overview" },
    { href: `${base}/creators`, label: `Creators (${v.invites.length})` },
    { href: `${base}/approvals`, label: `Approvals${approvals + escalatedN ? ` (${approvals + escalatedN})` : ""}` },
    { href: `${base}/emails`, label: `Emails (${v.emails.length})` },
  ];
  return (
    <>
      <div className="card-head" style={{ marginBottom: 10 }}>
        <div>
          <h1 style={{ margin: 0, fontSize: 22 }}>{v.invites[0]?.campaign ?? "Campaign"}</h1>
          <div className="row small muted" style={{ marginTop: 4 }}>
            <span className="tag">{v.campaign_id}</span><span className="tag">{v.file_name}</span>
            <span className="tag">{v.negotiation === "firm" ? "Firm + approval" : "Standard (auto)"}</span>
            <span>Started {when(v.created_at)}</span>
          </div>
        </div>
        <div className="row">
          <span className="small muted">Simulate time:</span>
          {[v.timing.reminder_after_min + 1, v.timing.reminder_after_min + v.timing.no_response_after_min + 1, v.timing.deadline_min + 1].map((x) => (
            <button key={x} className="btn btn-ghost btn-sm" disabled={busy || !!v.summary_sent_at} onClick={() => onJump(x)}>+{x} min</button>
          ))}
        </div>
      </div>
      <div className="subtabs mb" role="tablist">
        {tabs.map((t) => <Link key={t.href} href={t.href} className={path === t.href ? "on" : ""} role="tab" aria-selected={path === t.href}>{t.label}{t.label.startsWith("Approvals") && approvals + escalatedN ? <i className="dot" /> : null}</Link>)}
      </div>
    </>
  );
}

/** Wraps a campaign page: loads it, shows header/tabs, handles not-found. */
export function CampaignPage({ id, children }: { id: string; children: (c: ReturnType<typeof useCampaign>) => React.ReactNode }) {
  const c = useCampaign(id);
  const jump = async (minutes: number) => {
    const j = await c.post("/api/tick", { minutes });
    const ch: string[] = j.results?.[0]?.changes ?? [];
    say(`+${minutes} min: ${ch.length ? ch.join("; ") : "nothing due"}${j.results?.[0]?.summary_sent ? " · summary sent" : ""}`);
  };
  return (
    <Shell crumbs={<><Link href="/">Home</Link> <span>›</span> <Link href="/campaigns">Campaigns</Link> <span>›</span> <b>{id}</b></>}>
      {c.missing && <div className="card empty">Campaign not found. <Link href="/campaigns">See all campaigns</Link></div>}
      {!c.view && !c.missing && <div className="card empty">Loading campaign…</div>}
      {c.view && <><CampaignHeader v={c.view} busy={c.busy} onJump={jump} />{children(c)}</>}
    </Shell>
  );
}

/** Actions for an ESCALATED creator: confirm at a fee, decline, send a message, or hand back to automation. */
export function ResolvePanel({ r, busy, closed, onDone, onCancel, post }: {
  r: Invite; busy: boolean; closed: boolean; onDone?: () => void; onCancel?: () => void;
  post: (path: string, body: object) => Promise<{ ok?: boolean; message?: string; error?: string }>;
}) {
  const [fee, setFee] = useState(String(r.offered_fee));
  const [note, setNote] = useState("");
  const act = async (action: "confirm" | "decline" | "message" | "resume") => {
    const j = await post("/api/resolve", { invite_id: r.invite_id, action, fee: action === "confirm" ? Number(fee) : undefined, message: note || undefined });
    say(`${r.invite_id}: ${j.message ?? j.error}`);
    if (j.ok) { setNote(""); onDone?.(); }
  };
  const feeNum = Number(fee);
  const overMax = Number.isFinite(feeNum) && feeNum > r.max_fee;
  return (
    <div className="resolve">
      <div className="small muted" style={{ marginBottom: 8 }}>{r.reason}. Decide what happens next. Your note (optional) is added to the email to {r.creator_name.split(" ")[0]}.</div>
      <textarea placeholder={`Optional note to ${r.creator_name}, e.g. "We can agree to 30-day exclusivity."`} value={note} onChange={(e) => setNote(e.target.value)} />
      <div className="row" style={{ marginTop: 10 }}>
        <label className="fee-input">₹<input type="number" min={1} max={r.max_fee} step={500} value={fee} onChange={(e) => setFee(e.target.value)} aria-label="Fee to confirm" /></label>
        <button className="btn btn-ok btn-sm" disabled={busy || overMax || !(feeNum > 0)} onClick={() => act("confirm")}>✓ Confirm deal at {inr(feeNum || 0)}</button>
        <button className="btn btn-danger btn-sm" disabled={busy} onClick={() => act("decline")}>✕ Decline</button>
        <button className="btn btn-ghost btn-sm" disabled={busy || !note.trim()} onClick={() => act("message")} title="Send your note and keep handling it yourself">✉ Send message only</button>
        <button className="btn btn-ghost btn-sm" disabled={busy || closed} onClick={() => act("resume")} title={closed ? "Campaign already closed" : "Let the system continue negotiating"}>↺ Hand back to auto</button>
        {onCancel && <button className="btn btn-ghost btn-sm" onClick={onCancel}>Cancel</button>}
      </div>
      <div className="small muted" style={{ marginTop: 6 }}>
        {overMax ? <span style={{ color: "var(--bad)" }}>Above the approved max of {inr(r.max_fee)}; not allowed.</span> : <>Approved max for this creator: {inr(r.max_fee)} (never shown to the creator).</>}
      </div>
    </div>
  );
}

export function ApprovalCard({ r, busy, onDecide }: { r: Invite; busy: boolean; onDecide: (d: "approve" | "reject") => void }) {
  return (
    <div className="approval">
      <div className="row" style={{ justifyContent: "space-between" }}>
        <div className="who">
          <span className="avatar" style={{ background: colorFor(r.creator_name) }}>{initials(r.creator_name)}</span>
          <div><b>{r.creator_name}</b> <code className="muted">{r.invite_id}</code><div className="small">{r.approval!.proposal}</div></div>
        </div>
        <div className="row">
          <button className="btn btn-ok btn-sm" disabled={busy} onClick={() => onDecide("approve")}>✓ Approve and send</button>
          <button className="btn btn-danger btn-sm" disabled={busy} onClick={() => onDecide("reject")}>✕ Reject, I&apos;ll handle it</button>
        </div>
      </div>
      {r.approval!.email_preview && <details open><summary className="small" style={{ cursor: "pointer", marginTop: 8 }}>Email that will be sent</summary><pre>{r.approval!.email_preview}</pre></details>}
    </div>
  );
}
