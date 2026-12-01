"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";

type Invite = {
  invite_id: string; creator_name: string; creator_email: string; campaign: string; deliverables: string;
  post_deadline: string; manager_email: string; standard_fee: number; max_fee: number; status: string;
  fee: number | null; offered_fee: number; reason: string; counter_used: boolean; clarify_used: boolean; reminder_sent: boolean;
  approval: { proposal: string; created_at: string; email_preview: string | null } | null;
};
type Email = { id: string; at: string; direction: "in" | "out"; kind: string; invite_id: string | null; to: string; from: string; subject: string; body: string; delivery: string; reading?: { intent: string; fee: number | null; source: string } };
type View = {
  ok: true; campaign_id: string; created_at: string; file_name: string; all_closed: boolean; summary_lines: string[]; summary_sent_at: string | null;
  negotiation?: string; timing: { reminder_after_min: number; no_response_after_min: number; deadline_min: number };
  metrics: Record<string, number | null>; invites: Invite[]; emails: Email[];
};
type Recent = { campaign_id: string; created_at: string; file_name: string; metrics: Record<string, number>; all_closed: boolean };
type Fail = { ok: false; error: string; errors?: string[]; manager_notified?: { to: string; subject: string; delivery: string }[] };

const inr = (n: number | null | undefined) => {
  if (n === null || n === undefined) return "-";
  const s = String(Math.round(n)), l = s.slice(-3), r = s.slice(0, -3).replace(/\B(?=(\d{2})+(?!\d))/g, ",");
  return "₹" + (r ? r + "," + l : l);
};
const STATUS = [
  { key: "CONFIRMED", label: "Confirmed", color: "var(--ok)" },
  { key: "PENDING", label: "In negotiation", color: "var(--info)" },
  { key: "ESCALATED", label: "Escalated to you", color: "var(--esc)" },
  { key: "DECLINED", label: "Declined", color: "var(--bad)" },
  { key: "NO_RESPONSE", label: "No response", color: "var(--idle)" },
] as const;
const AVATAR = ["#12a37a", "#0e7c8f", "#6d5ae6", "#e0761a", "#d6457a", "#2f7fe0", "#8a5cf0", "#159a9c"];
const initials = (n: string) => n.split(/\s+/).map((p) => p[0]).slice(0, 2).join("").toUpperCase();
const colorFor = (s: string) => AVATAR[[...s].reduce((a, c) => a + c.charCodeAt(0), 0) % AVATAR.length];
const when = (iso: string) => new Date(iso).toLocaleString([], { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

function Donut({ parts, total, center }: { parts: { value: number; color: string }[]; total: number; center: string }) {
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

function Kpi({ icon, value, label, color }: { icon: string; value: React.ReactNode; label: string; color: string }) {
  return <div className="kpi" style={{ ["--c" as string]: color }}><div className="ic">{icon}</div><b>{value}</b><span>{label}</span></div>;
}

export default function Home() {
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [fail, setFail] = useState<Fail | null>(null);
  const [view, setView] = useState<View | null>(null);
  const [recent, setRecent] = useState<Recent[]>([]);
  const [replyFor, setReplyFor] = useState<string | null>(null);
  const [replyText, setReplyText] = useState("");
  const [toast, setToast] = useState("");
  const [fast, setFast] = useState(false);
  const [style, setStyle] = useState<"firm" | "standard">("firm");
  const [filter, setFilter] = useState<string>("ALL");
  const [over, setOver] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const say = (t: string) => { setToast(t); setTimeout(() => setToast(""), 5000); };

  const load = useCallback(async (id: string) => {
    const r = await fetch(`/api/campaigns/${encodeURIComponent(id)}`, { cache: "no-store" });
    const j = await r.json().catch(() => null);
    if (j?.ok) setView(j);
    else { setView(null); say("Campaign not found"); }
  }, []);
  const loadRecent = useCallback(async () => {
    const r = await fetch("/api/campaigns", { cache: "no-store" }).catch(() => null);
    const j = await r?.json().catch(() => null);
    if (j?.ok) setRecent(j.campaigns);
  }, []);

  // URL (?c=id) drives the screen, so the browser Back button works too.
  const syncFromUrl = useCallback(() => {
    const id = new URLSearchParams(window.location.search).get("c");
    setFail(null); setReplyFor(null); setFilter("ALL");
    if (id) load(id); else { setView(null); loadRecent(); }
  }, [load, loadRecent]);
  useEffect(() => {
    syncFromUrl();
    window.addEventListener("popstate", syncFromUrl);
    return () => window.removeEventListener("popstate", syncFromUrl);
  }, [syncFromUrl]);
  useEffect(() => {
    if (!view || view.summary_sent_at) return;
    const t = setInterval(() => load(view.campaign_id), 20000);
    return () => clearInterval(t);
  }, [view, load]);

  const open = (id: string) => { window.history.pushState(null, "", `?c=${id}`); setFail(null); setFilter("ALL"); load(id); window.scrollTo({ top: 0 }); };
  const goHome = () => { window.history.pushState(null, "", "/"); setView(null); setFail(null); loadRecent(); window.scrollTo({ top: 0 }); };
  const goBack = () => { if (window.history.length > 1) window.history.back(); else goHome(); };

  async function upload() {
    if (!file) return;
    setBusy(true); setFail(null);
    const fd = new FormData();
    fd.append("file", file);
    fd.append("negotiation", style);
    if (fast) { fd.append("reminder_after_min", "2"); fd.append("no_response_after_min", "2"); fd.append("deadline_min", "10"); }
    try {
      const r = await fetch("/api/campaigns", { method: "POST", body: fd });
      const j = await r.json();
      if (!j.ok) setFail(j);
      else { window.history.pushState(null, "", `?c=${j.campaign_id}`); setView(j); setFile(null); say(`Outreach started: ${j.invites.length} offers sent`); }
    } catch (e) { setFail({ ok: false, error: (e as Error).message }); }
    finally { setBusy(false); }
  }
  async function sendReply(inviteId: string) {
    if (!view || !replyText.trim()) return;
    setBusy(true);
    const r = await fetch("/api/reply", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ campaign_id: view.campaign_id, invite_id: inviteId, text: replyText }) });
    const j = await r.json();
    say(`${inviteId}: ${j.note ?? j.message ?? j.error}`);
    setReplyText(""); setReplyFor(null);
    await load(view.campaign_id); setBusy(false);
  }
  async function decide(inviteId: string, decision: "approve" | "reject") {
    if (!view) return;
    setBusy(true);
    const r = await fetch("/api/approve", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ campaign_id: view.campaign_id, invite_id: inviteId, decision }) });
    const j = await r.json();
    say(`${inviteId}: ${j.message ?? j.error}`);
    await load(view.campaign_id); setBusy(false);
  }
  async function jump(minutes: number) {
    if (!view) return;
    setBusy(true);
    const r = await fetch("/api/tick", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ campaign_id: view.campaign_id, minutes }) });
    const j = await r.json();
    const ch: string[] = j.results?.[0]?.changes ?? [];
    say(`+${minutes} min: ${ch.length ? ch.join("; ") : "nothing due"}${j.results?.[0]?.summary_sent ? " · summary sent" : ""}`);
    await load(view.campaign_id); setBusy(false);
  }

  const totals = useMemo(() => recent.reduce((t, c) => ({
    campaigns: t.campaigns + 1, invites: t.invites + (c.metrics.invites || 0), confirmed: t.confirmed + (c.metrics.confirmed || 0),
    spend: t.spend + (c.metrics.spend_confirmed || 0), approvals: t.approvals + (c.metrics.awaiting_approval || 0), above: t.above + (c.metrics.deals_above_max || 0),
  }), { campaigns: 0, invites: 0, confirmed: 0, spend: 0, approvals: 0, above: 0 }), [recent]);

  const m = view?.metrics;
  const counts = useMemo(() => {
    const o: Record<string, number> = {};
    for (const i of view?.invites ?? []) o[i.status] = (o[i.status] ?? 0) + 1;
    return o;
  }, [view]);
  const approvals = view?.invites.filter((r) => r.approval) ?? [];
  const shown = (view?.invites ?? []).filter((r) => filter === "ALL" || (filter === "APPROVAL" ? !!r.approval : r.status === filter));
  const budgetMax = (view?.invites ?? []).filter((r) => r.status === "CONFIRMED").reduce((s, r) => s + r.max_fee, 0);
  const closed = (m?.invites ?? 0) - (m?.pending ?? 0);

  return (
    <>
      <header className="topbar">
        <div className="topbar-in">
          <button className="logo" onClick={goHome} aria-label="Glowleaf home">
            <span className="logo-mark">✿</span>
            <span>Glowleaf<small>Creator Outreach</small></span>
          </button>
          <div className="nav-btns">
            <button className="btn btn-ghost btn-sm" onClick={goBack} aria-label="Go back">← Back</button>
            <button className="btn btn-ghost btn-sm" onClick={goHome} aria-label="Go to home">⌂ Home</button>
          </div>
          <div className="crumbs">{view ? <>Home <span>›</span> <b>{view.campaign_id}</b></> : <b>Dashboard</b>}</div>
          <div className="spacer" />
          <a className="btn btn-ghost btn-sm tpl" href="/samples/glowleaf_template.xlsx" download>⬇ Template</a>
        </div>
      </header>

      <main className="wrap">
        {!view && (
          <>
            <section className="hero">
              <h1>Lock creator deals in hours, not days</h1>
              <p>Upload the campaign roster. Every creator gets their offer, replies are read and negotiated within your approved limits, tough moves wait for your approval, and you get one summary when everyone is accounted for.</p>
              <div className="steps">
                <div className="step"><b>1 · Upload</b>Roster is checked first. Errors stop everything.</div>
                <div className="step"><b>2 · Offer</b>Each creator gets the standard fee by email.</div>
                <div className="step"><b>3 · Negotiate</b>Firm by default. Fee raises need your approval.</div>
                <div className="step"><b>4 · Report</b>One summary: confirmed, declined, escalated, no response.</div>
              </div>
            </section>

            <div className="kpis mb">
              <Kpi icon="▦" value={totals.campaigns} label="Recent campaigns" color="var(--brand-2)" />
              <Kpi icon="✉" value={totals.invites} label="Creators invited" color="var(--info)" />
              <Kpi icon="✓" value={totals.confirmed} label="Deals confirmed" color="var(--ok)" />
              <Kpi icon="₹" value={inr(totals.spend)} label="Confirmed spend" color="var(--brand-3)" />
              <Kpi icon="!" value={totals.approvals} label="Waiting for your approval" color="var(--warn)" />
              <Kpi icon="⛨" value={totals.above} label="Deals above approved max" color="var(--bad)" />
            </div>

            <div className="grid g-main">
              <section className="card">
                <h2>Start a campaign</h2>
                <p className="sub">Sheets: <b>Creators</b> (creator_id, name, email, niche, standard_fee, max_fee) and <b>Invitations</b> (invite_id, creator_id, campaign, deliverables, post_deadline, manager_email).</p>
                <div className={`drop ${over ? "over" : ""}`} onClick={() => fileRef.current?.click()}
                  onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)}
                  onDrop={(e) => { e.preventDefault(); setOver(false); const f = e.dataTransfer.files?.[0]; if (f) setFile(f); }}
                  role="button" tabIndex={0} onKeyDown={(e) => { if (e.key === "Enter") fileRef.current?.click(); }} aria-label="Choose roster file">
                  <input ref={fileRef} type="file" accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" onChange={(e) => setFile(e.target.files?.[0] ?? null)} aria-label="Roster file" />
                  <div className="big">📄</div>
                  <div><b>{file ? file.name : "Drop the roster .xlsx here"}</b></div>
                  <div className="small muted">{file ? `${(file.size / 1024).toFixed(1)} KB · ready to upload` : "or click to browse"}</div>
                </div>
                <div className="row" style={{ marginTop: 14, justifyContent: "space-between" }}>
                  <div className="row">
                    <span className="small muted">Negotiation</span>
                    <div className="seg" role="group" aria-label="Negotiation style">
                      <button className={style === "firm" ? "on" : ""} onClick={() => setStyle("firm")}>Firm + approval</button>
                      <button className={style === "standard" ? "on" : ""} onClick={() => setStyle("standard")}>Standard (auto)</button>
                    </div>
                    <label className="switch"><input type="checkbox" checked={fast} onChange={(e) => setFast(e.target.checked)} /> Demo timing</label>
                  </div>
                  <button className="btn btn-primary" onClick={upload} disabled={!file || busy}>{busy ? "Starting…" : "Upload and start outreach →"}</button>
                </div>
                <p className="small muted" style={{ marginBottom: 0 }}>
                  {style === "firm" ? "Firm: the quoted fee is held on the first push; raises, final offers and declines wait for your approval." : "Standard: any ask up to the approved max is agreed automatically; one final offer at the max, then a polite no."}
                </p>
                {fail && (
                  <div className="errors" role="alert" style={{ marginTop: 14 }}>
                    <b>{fail.error}</b>
                    {fail.errors?.length ? <ul>{fail.errors.map((e, i) => <li key={i}>{e}</li>)}</ul> : null}
                    <div className="small" style={{ marginTop: 6 }}>{fail.manager_notified?.length ? `Manager notified: ${fail.manager_notified.map((n) => n.to).join(", ")}` : "No valid manager email in the file, so no notification was sent."}</div>
                  </div>
                )}
              </section>

              <section className="card">
                <h2>Sample files</h2>
                <p className="sub">Try the flow without real creators. Test addresses are never emailed.</p>
                <div className="grid">
                  <a className="btn btn-ghost" href="/samples/glowleaf_sample_dataset.xlsx" download>★ 12-creator sample dataset</a>
                  <a className="btn btn-ghost" href="/samples/sample_campaign.xlsx" download>✓ 10-creator campaign</a>
                  <a className="btn btn-ghost" href="/samples/bad_roster.xlsx" download>✕ Roster with errors</a>
                  <a className="btn btn-ghost" href="/samples/missing_sheet.xlsx" download>✕ Missing sheet</a>
                  <a className="btn btn-ghost" href="/samples/glowleaf_template.xlsx" download>⬇ Blank template</a>
                </div>
              </section>
            </div>

            <section className="card" style={{ marginTop: 16 }}>
              <div className="card-head"><div><h2>Recent campaigns</h2><p className="sub" style={{ margin: 0 }}>Open one to see its dashboard.</p></div></div>
              {recent.length === 0 ? <div className="empty">No campaigns yet. Upload a roster to start.</div> : (
                <div className="grid g-3">
                  {recent.map((c) => {
                    const tot = c.metrics.invites || 1;
                    return (
                      <div key={c.campaign_id} className="card camp-card" onClick={() => open(c.campaign_id)} role="button" tabIndex={0} onKeyDown={(e) => { if (e.key === "Enter") open(c.campaign_id); }}>
                        <div className="row" style={{ justifyContent: "space-between" }}>
                          <b className="small">{c.file_name}</b>
                          {c.metrics.awaiting_approval ? <span className="pill APPROVAL">{c.metrics.awaiting_approval} to approve</span> : <span className={`pill ${c.all_closed ? "CONFIRMED" : "PENDING"}`}>{c.all_closed ? "Done" : "Live"}</span>}
                        </div>
                        <div className="small muted">{when(c.created_at)} · {c.metrics.invites} creators</div>
                        <div className="bar" style={{ marginTop: 10 }}>
                          {STATUS.map((s) => {
                            const k = { CONFIRMED: "confirmed", PENDING: "pending", ESCALATED: "escalated", DECLINED: "declined", NO_RESPONSE: "no_response" }[s.key];
                            return <div key={s.key} style={{ width: `${((c.metrics[k] || 0) / tot) * 100}%`, background: s.color }} />;
                          })}
                        </div>
                        <div className="small" style={{ marginTop: 8 }}><b>{c.metrics.confirmed}</b> confirmed · <b>{inr(c.metrics.spend_confirmed)}</b></div>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>
          </>
        )}

        {view && m && (
          <>
            <div className="card-head" style={{ marginBottom: 14 }}>
              <div>
                <h1 style={{ margin: 0, fontSize: 22 }}>{view.invites[0]?.campaign ?? "Campaign"}</h1>
                <div className="row small muted" style={{ marginTop: 4 }}>
                  <span className="tag">{view.campaign_id}</span><span className="tag">{view.file_name}</span>
                  <span className="tag">{view.negotiation === "firm" ? "Firm + approval" : "Standard (auto)"}</span>
                  <span>Started {when(view.created_at)}</span>
                </div>
              </div>
              <div className="row">
                <span className="small muted">Simulate time:</span>
                {[view.timing.reminder_after_min + 1, view.timing.reminder_after_min + view.timing.no_response_after_min + 1, view.timing.deadline_min + 1].map((x) => (
                  <button key={x} className="btn btn-ghost btn-sm" disabled={busy || !!view.summary_sent_at} onClick={() => jump(x)}>+{x} min</button>
                ))}
              </div>
            </div>

            <div className="kpis mb">
              <Kpi icon="✉" value={m.invites} label="Creators invited" color="var(--info)" />
              <Kpi icon="✓" value={m.confirmed} label="Confirmed" color="var(--ok)" />
              <Kpi icon="!" value={m.awaiting_approval ?? 0} label="Waiting for your approval" color="var(--warn)" />
              <Kpi icon="↗" value={m.escalated} label="Escalated to you" color="var(--esc)" />
              <Kpi icon="✕" value={(m.declined ?? 0) + (m.no_response ?? 0)} label="Declined / no response" color="var(--bad)" />
              <Kpi icon="₹" value={inr(m.spend_confirmed)} label="Confirmed spend" color="var(--brand-3)" />
            </div>

            {approvals.length > 0 && (
              <section className="card mb" style={{ borderColor: "var(--warn)", borderWidth: 2 }}>
                <div className="card-head"><div><h2>⚑ Waiting for your approval ({approvals.length})</h2><p className="sub" style={{ margin: 0 }}>These creators are negotiating hard. Nothing goes to them until you decide.</p></div></div>
                {approvals.map((r) => (
                  <div key={r.invite_id} className="approval">
                    <div className="row" style={{ justifyContent: "space-between" }}>
                      <div className="who">
                        <span className="avatar" style={{ background: colorFor(r.creator_name) }}>{initials(r.creator_name)}</span>
                        <div><b>{r.creator_name}</b> <code className="muted">{r.invite_id}</code><div className="small">{r.approval!.proposal}</div></div>
                      </div>
                      <div className="row">
                        <button className="btn btn-ok btn-sm" disabled={busy} onClick={() => decide(r.invite_id, "approve")}>✓ Approve and send</button>
                        <button className="btn btn-danger btn-sm" disabled={busy} onClick={() => decide(r.invite_id, "reject")}>✕ Reject, I&apos;ll handle it</button>
                      </div>
                    </div>
                    {r.approval!.email_preview && <details><summary className="small" style={{ cursor: "pointer", marginTop: 8 }}>Preview the email</summary><pre>{r.approval!.email_preview}</pre></details>}
                  </div>
                ))}
              </section>
            )}

            <div className="grid g-main mb">
              <section className="card">
                <h2>Where every creator stands</h2>
                <p className="sub">{closed} of {m.invites} accounted for{view.summary_sent_at ? " · summary sent" : ""}</p>
                <div className="donut-wrap">
                  <Donut total={m.invites ?? 0} center={`${closed}/${m.invites}`} parts={STATUS.map((s) => ({ value: counts[s.key] ?? 0, color: s.color }))} />
                  <div className="legend">
                    {STATUS.map((s) => <div key={s.key}><i style={{ background: s.color }} />{s.label} <b>{counts[s.key] ?? 0}</b></div>)}
                  </div>
                </div>
                <div className="meter-label"><span>Spend vs approved max (confirmed deals)</span><b>{inr(m.spend_confirmed)} / {inr(budgetMax)}</b></div>
                <div className="bar"><div style={{ width: `${budgetMax ? Math.min(100, ((m.spend_confirmed ?? 0) / budgetMax) * 100) : 0}%`, background: "var(--grad)" }} /></div>
                <div className="meter-label"><span>Deals above approved max</span><b style={{ color: m.deals_above_max ? "var(--bad)" : "var(--ok)" }}>{m.deals_above_max}</b></div>
              </section>
              <section className="card">
                <div className="card-head" style={{ marginBottom: 8 }}>
                  <h2>Creator outreach summary</h2>
                  {view.summary_sent_at ? <span className="pill CONFIRMED">Sent {when(view.summary_sent_at)}</span> : <span className="pill PENDING">Waiting</span>}
                </div>
                <pre className="summary">{view.summary_lines.join("\n")}</pre>
                <div className="row" style={{ marginTop: 10 }}>
                  <button className="btn btn-ghost btn-sm" onClick={() => { navigator.clipboard?.writeText(view.summary_lines.join("\n")); say("Summary copied"); }}>⧉ Copy</button>
                  <a className="btn btn-ghost btn-sm" href={`/api/campaigns/${view.campaign_id}/summary`} target="_blank" rel="noreferrer">Plain text ↗</a>
                </div>
              </section>
            </div>

            <section className="card mb">
              <div className="card-head">
                <div><h2>Invitations</h2><p className="sub" style={{ margin: 0 }}>Use “Reply as creator” to play a creator in a demo.</p></div>
                <div className="tabs" role="tablist">
                  {[["ALL", `All ${m.invites}`], ["APPROVAL", `Approval ${approvals.length}`], ...STATUS.map((s) => [s.key, `${s.label} ${counts[s.key] ?? 0}`])].map(([k, l]) => (
                    <button key={k} className={filter === k ? "on" : ""} onClick={() => setFilter(k)} role="tab" aria-selected={filter === k}>{l}</button>
                  ))}
                </div>
              </div>
              <div className="tw">
                <table>
                  <thead><tr><th>Creator</th><th>Invite</th><th>Status</th><th>Fee</th><th>On table</th><th>What happened</th><th></th></tr></thead>
                  <tbody>
                    {shown.map((r) => (
                      <tr key={r.invite_id}>
                        <td><div className="who"><span className="avatar" style={{ background: colorFor(r.creator_name) }}>{initials(r.creator_name)}</span><div><b>{r.creator_name}</b><div className="small muted">{r.creator_email}</div></div></div></td>
                        <td><code>{r.invite_id}</code></td>
                        <td><span className={`pill ${r.approval ? "APPROVAL" : r.status}`}>{r.approval ? "APPROVAL" : r.status.replace("_", " ")}</span></td>
                        <td><b>{inr(r.fee)}</b></td>
                        <td className="small">{inr(r.offered_fee)}<div className="muted">std {inr(r.standard_fee)} · max {inr(r.max_fee)}</div></td>
                        <td className="small" style={{ minWidth: 220 }}>{r.reason}
                          {replyFor === r.invite_id && (
                            <div style={{ marginTop: 8 }}>
                              <textarea autoFocus placeholder={`Reply as ${r.creator_name}, e.g. "Can you do 13k?"`} value={replyText} onChange={(e) => setReplyText(e.target.value)} />
                              <div className="row" style={{ marginTop: 6 }}><button className="btn btn-primary btn-sm" disabled={busy || !replyText.trim()} onClick={() => sendReply(r.invite_id)}>Send reply</button><button className="btn btn-ghost btn-sm" onClick={() => setReplyFor(null)}>Cancel</button></div>
                            </div>
                          )}
                        </td>
                        <td>{r.status === "PENDING" && replyFor !== r.invite_id && <button className="btn btn-ghost btn-sm" onClick={() => { setReplyFor(r.invite_id); setReplyText(""); }}>↩ Reply as creator</button>}</td>
                      </tr>
                    ))}
                    {shown.length === 0 && <tr><td colSpan={7} className="empty">Nothing in this view.</td></tr>}
                  </tbody>
                </table>
              </div>
            </section>

            <section className="card">
              <div className="card-head"><div><h2>Email activity ({view.emails.length})</h2><p className="sub" style={{ margin: 0 }}>Every email sent and received, newest first. Click one to read it.</p></div></div>
              <div className="feed">
                {[...view.emails].reverse().map((e) => (
                  <details key={e.id} className="mail">
                    <summary>
                      <div className="subj"><span className={`dir ${e.direction}`}>{e.direction === "in" ? "↙" : "↗"}</span>{e.subject}</div>
                      <div className="meta"><span>{e.direction === "in" ? `from ${e.from}` : `to ${e.to}`}</span><span className="tag">{e.kind.replace("_", " ")}</span><span>{e.delivery}</span>{e.reading && <span>read as {e.reading.intent}{e.reading.fee ? ` ${inr(e.reading.fee)}` : ""} · {e.reading.source}</span>}<span>{when(e.at)}</span></div>
                    </summary>
                    <pre>{e.body}</pre>
                  </details>
                ))}
              </div>
            </section>
          </>
        )}
      </main>
      <footer className="foot">
        API: <code>POST /api/campaigns</code> · <code>POST /api/reply</code> · <code>POST /api/approve</code> · <code>POST /api/tick</code> · <code>GET /api/campaigns/:id</code> · <code>GET /api/campaigns/:id/summary</code> · <a href="/api/health">health</a>
      </footer>
      {toast && <div className="toast" role="status">{toast}</div>}
    </>
  );
}
