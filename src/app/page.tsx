"use client";

import { useCallback, useEffect, useRef, useState } from "react";

type Invite = {
  invite_id: string; creator_name: string; creator_email: string; campaign: string; deliverables: string;
  post_deadline: string; manager_email: string; standard_fee: number; max_fee: number; status: string;
  fee: number | null; offered_fee: number; reason: string; counter_used: boolean; clarify_used: boolean; reminder_sent: boolean;
  approval: { proposal: string; created_at: string; email_preview: string | null } | null;
};
type Email = { id: string; at: string; direction: "in" | "out"; kind: string; invite_id: string | null; to: string; from: string; subject: string; body: string; delivery: string; reading?: { intent: string; fee: number | null; source: string } };
type View = {
  ok: true; campaign_id: string; created_at: string; file_name: string; all_closed: boolean; summary_lines: string[]; summary_sent_at: string | null;
  timing: { reminder_after_min: number; no_response_after_min: number; deadline_min: number };
  metrics: Record<string, number | null>; invites: Invite[]; emails: Email[];
};
type Fail = { ok: false; error: string; errors?: string[]; manager_notified?: { to: string; subject: string; delivery: string }[] };

const inr = (n: number | null | undefined) => {
  if (n === null || n === undefined) return "-";
  const s = String(Math.round(n)), l = s.slice(-3), r = s.slice(0, -3).replace(/\B(?=(\d{2})+(?!\d))/g, ",");
  return "₹" + (r ? r + "," + l : l);
};

export default function Home() {
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [fail, setFail] = useState<Fail | null>(null);
  const [view, setView] = useState<View | null>(null);
  const [recent, setRecent] = useState<{ campaign_id: string; created_at: string; file_name: string; metrics: Record<string, number> }[]>([]);
  const [replyFor, setReplyFor] = useState<string | null>(null);
  const [replyText, setReplyText] = useState("");
  const [note, setNote] = useState("");
  const [fast, setFast] = useState(false);
  const [style, setStyle] = useState<"firm" | "standard">("firm");
  const fileRef = useRef<HTMLInputElement>(null);

  const load = useCallback(async (id: string) => {
    const r = await fetch(`/api/campaigns/${encodeURIComponent(id)}`, { cache: "no-store" });
    const j = await r.json();
    if (j.ok) setView(j);
  }, []);

  const loadRecent = useCallback(async () => {
    const r = await fetch("/api/campaigns", { cache: "no-store" }).catch(() => null);
    const j = await r?.json().catch(() => null);
    if (j?.ok) setRecent(j.campaigns);
  }, []);

  useEffect(() => {
    const id = new URLSearchParams(window.location.search).get("c");
    if (id) load(id);
    loadRecent();
  }, [load, loadRecent]);

  // Keep the view fresh (this also runs reminders and the deadline on the server).
  useEffect(() => {
    if (!view || view.summary_sent_at) return;
    const t = setInterval(() => load(view.campaign_id), 20000);
    return () => clearInterval(t);
  }, [view, load]);

  async function upload() {
    if (!file) return;
    setBusy(true); setFail(null); setView(null); setNote("");
    const fd = new FormData();
    fd.append("file", file);
    fd.append("negotiation", style);
    if (fast) { fd.append("reminder_after_min", "2"); fd.append("no_response_after_min", "2"); fd.append("deadline_min", "10"); }
    try {
      const r = await fetch("/api/campaigns", { method: "POST", body: fd });
      const j = await r.json();
      if (!j.ok) setFail(j);
      else { setView(j); window.history.replaceState(null, "", `?c=${j.campaign_id}`); loadRecent(); }
    } catch (e) {
      setFail({ ok: false, error: (e as Error).message });
    } finally { setBusy(false); }
  }

  async function sendReply(inviteId: string) {
    if (!view || !replyText.trim()) return;
    setBusy(true);
    const r = await fetch("/api/reply", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ campaign_id: view.campaign_id, invite_id: inviteId, text: replyText }) });
    const j = await r.json();
    setNote(`${inviteId}: ${j.note ?? j.message ?? j.error}`);
    setReplyText(""); setReplyFor(null);
    await load(view.campaign_id);
    setBusy(false);
  }

  async function decide(inviteId: string, decision: "approve" | "reject") {
    if (!view) return;
    setBusy(true);
    const r = await fetch("/api/approve", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ campaign_id: view.campaign_id, invite_id: inviteId, decision }) });
    const j = await r.json();
    setNote(`${inviteId}: ${j.message ?? j.error}`);
    await load(view.campaign_id);
    setBusy(false);
  }

  async function jump(minutes: number) {
    if (!view) return;
    setBusy(true);
    const r = await fetch("/api/tick", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ campaign_id: view.campaign_id, minutes }) });
    const j = await r.json();
    const ch: string[] = j.results?.[0]?.changes ?? [];
    setNote(`At +${minutes} min: ${ch.length ? ch.join("; ") : "nothing due"}${j.results?.[0]?.summary_sent ? " | summary sent" : ""}`);
    await load(view.campaign_id);
    setBusy(false);
  }

  const m = view?.metrics;

  return (
    <div className="wrap">
      <header className="top">
        <div>
          <h1>Glowleaf Creator Outreach</h1>
          <p>Upload the campaign roster. Every creator is offered their standard fee. In firm mode the fee is held on the first push, raised once on the second, offered at the approved max as a final offer on the third, then politely declined. The max is never exceeded or revealed. Exclusivity and ad-rights asks go to the manager. You get one summary when everyone is accounted for.</p>
        </div>
        <a className="btn ghost" href="/samples/glowleaf_template.xlsx" download>Download template</a>
      </header>

      <section className="card">
        <h2>1. Upload roster (.xlsx)</h2>
        <div className="row">
          <input ref={fileRef} type="file" accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" onChange={(e) => setFile(e.target.files?.[0] ?? null)} aria-label="Roster file" />
          <button onClick={upload} disabled={!file || busy}>{busy ? "Working..." : "Upload and start outreach"}</button>
          <label className="small muted">Negotiation{" "}
            <select value={style} onChange={(e) => setStyle(e.target.value as "firm" | "standard")} aria-label="Negotiation style">
              <option value="firm">Firm: hold the quoted fee, move only when pushed</option>
              <option value="standard">Standard: agree any ask up to the approved max</option>
            </select>
          </label>
          <label className="small muted"><input type="checkbox" checked={fast} onChange={(e) => setFast(e.target.checked)} /> Demo timing (reminder after 2 min, deadline 10 min)</label>
        </div>
        <p className="small muted" style={{ marginBottom: 0 }}>
          Sheets: <b>Creators</b> (creator_id, name, email, niche, standard_fee, max_fee) and <b>Invitations</b> (invite_id, creator_id, campaign, deliverables, post_deadline, manager_email).
          Samples: <a href="/samples/sample_campaign.xlsx" download>10-creator campaign</a> · <a href="/samples/bad_roster.xlsx" download>roster with errors</a> · <a href="/samples/missing_sheet.xlsx" download>missing sheet</a>
        </p>
      </section>

      {fail && (
        <section className="card">
          <div className="errors" role="alert">
            <b>{fail.error}</b>
            {fail.errors?.length ? <ul>{fail.errors.map((e, i) => <li key={i}>{e}</li>)}</ul> : null}
          </div>
          {fail.manager_notified?.length ? <p className="small muted">Manager notified: {fail.manager_notified.map((n) => `${n.to} (${n.delivery})`).join(", ")}</p> : <p className="small muted">No valid manager email in the file, so no notification email could be sent.</p>}
        </section>
      )}

      {view && m && (
        <>
          <section className="card">
            <div className="row" style={{ justifyContent: "space-between" }}>
              <h2 style={{ margin: 0 }}>2. Campaign {view.campaign_id}</h2>
              <span className="small muted">{view.file_name} · started {new Date(view.created_at).toLocaleString()}</span>
            </div>
            <div className="metrics" style={{ marginTop: 12 }}>
              <div className="metric"><b>{m.invites}</b><span>invitations</span></div>
              <div className="metric"><b>{m.confirmed}</b><span>confirmed</span></div>
              <div className="metric"><b>{m.declined}</b><span>declined</span></div>
              <div className="metric"><b>{m.escalated}</b><span>escalated to you</span></div>
              <div className="metric"><b>{m.no_response}</b><span>no response</span></div>
              <div className="metric"><b>{m.pending}</b><span>still open</span></div>
              <div className="metric"><b>{m.awaiting_approval ?? 0}</b><span>waiting for your approval</span></div>
              <div className="metric"><b>{m.deals_above_max}</b><span>deals above approved max</span></div>
              <div className="metric"><b>{inr(m.spend_confirmed as number)}</b><span>confirmed spend</span></div>
              <div className="metric"><b>{m.minutes_to_summary ?? "-"}</b><span>minutes to summary</span></div>
            </div>
          </section>

          {view.invites.some((r) => r.approval) && (
            <section className="card" style={{ borderColor: "var(--warn)", borderWidth: 2 }}>
              <h2>Waiting for your approval</h2>
              <p className="small muted" style={{ marginTop: 0 }}>These creators are negotiating hard. Nothing goes to them until you approve. Rejecting hands the creator to you (ESCALATED).</p>
              {view.invites.filter((r) => r.approval).map((r) => (
                <div key={r.invite_id} className="mail" style={{ borderLeft: "4px solid var(--warn)" }}>
                  <div className="row" style={{ justifyContent: "space-between" }}>
                    <span><code>{r.invite_id}</code> · {r.creator_name} · <b>{r.approval!.proposal}</b></span>
                    <span className="row">
                      <button disabled={busy} onClick={() => decide(r.invite_id, "approve")}>Approve and send</button>
                      <button className="ghost" disabled={busy} onClick={() => decide(r.invite_id, "reject")}>Reject, I'll handle it</button>
                    </span>
                  </div>
                  {r.approval!.email_preview && <details><summary className="small">Email that will be sent</summary><pre>{r.approval!.email_preview}</pre></details>}
                </div>
              ))}
            </section>
          )}

          <section className="card">
            <div className="row" style={{ justifyContent: "space-between" }}>
              <h2 style={{ margin: 0 }}>Invitations</h2>
              <div className="row small">
                <span className="muted">Simulate time since upload:</span>
                {[view.timing.reminder_after_min + 1, view.timing.reminder_after_min + view.timing.no_response_after_min + 1, view.timing.deadline_min + 1].map((x) => (
                  <button key={x} className="ghost" disabled={busy || !!view.summary_sent_at} onClick={() => jump(x)}>+{x} min</button>
                ))}
              </div>
            </div>
            {note && <p className="small" role="status">{note}</p>}
            <div className="tw">
              <table>
                <thead><tr><th>Invite</th><th>Creator</th><th>Status</th><th>Fee</th><th>On table / std / max</th><th>What happened</th><th></th></tr></thead>
                <tbody>
                  {view.invites.map((r) => (
                    <tr key={r.invite_id}>
                      <td><code>{r.invite_id}</code></td>
                      <td>{r.creator_name}<div className="small muted">{r.creator_email}</div></td>
                      <td><span className={`chip ${r.status}`}>{r.approval ? "AWAITING APPROVAL" : r.status}</span></td>
                      <td>{inr(r.fee)}</td>
                      <td className="small">{inr(r.offered_fee)} / {inr(r.standard_fee)} / {inr(r.max_fee)}</td>
                      <td className="small">{r.reason}
                        {replyFor === r.invite_id && (
                          <div className="replybox">
                            <textarea autoFocus placeholder={`Reply as ${r.creator_name}, e.g. "Can you do 13k?"`} value={replyText} onChange={(e) => setReplyText(e.target.value)} />
                            <div className="row"><button disabled={busy || !replyText.trim()} onClick={() => sendReply(r.invite_id)}>Send reply</button><button className="ghost" onClick={() => setReplyFor(null)}>Cancel</button></div>
                          </div>
                        )}
                      </td>
                      <td>{r.status === "PENDING" && replyFor !== r.invite_id && <button className="ghost small" onClick={() => { setReplyFor(r.invite_id); setReplyText(""); }}>Reply as creator</button>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          <div className="grid2">
            <section className="card">
              <h2>Creator outreach summary {view.summary_sent_at ? <span className="chip CONFIRMED">sent {new Date(view.summary_sent_at).toLocaleTimeString()}</span> : <span className="chip PENDING">waiting for open invites</span>}</h2>
              <pre className="summary">{view.summary_lines.join("\n")}</pre>
              <p className="small muted">Plain text: <a href={`/api/campaigns/${view.campaign_id}/summary`}>/api/campaigns/{view.campaign_id}/summary</a></p>
            </section>
            <section className="card">
              <h2>Emails ({view.emails.length})</h2>
              <div style={{ maxHeight: 520, overflowY: "auto" }}>
                {[...view.emails].reverse().map((e) => (
                  <details key={e.id} className={`mail ${e.direction}`}>
                    <summary>
                      <span className="subj">{e.direction === "in" ? "← " : "→ "}{e.subject}</span>
                      <div className="meta"><span>{e.direction === "in" ? `from ${e.from}` : `to ${e.to}`}</span><span>{e.kind}</span><span>{e.delivery}</span>{e.reading && <span>read as {e.reading.intent}{e.reading.fee ? ` ${inr(e.reading.fee)}` : ""} ({e.reading.source})</span>}<span>{new Date(e.at).toLocaleTimeString()}</span></div>
                    </summary>
                    <pre>{e.body}</pre>
                  </details>
                ))}
              </div>
            </section>
          </div>
        </>
      )}

      {recent.length > 0 && (
        <section className="card">
          <h2>Recent campaigns</h2>
          <ul className="small" style={{ margin: 0, paddingLeft: 18 }}>
            {recent.map((c) => (
              <li key={c.campaign_id}><a href={`?c=${c.campaign_id}`} onClick={(e) => { e.preventDefault(); window.history.replaceState(null, "", `?c=${c.campaign_id}`); setFail(null); load(c.campaign_id); }}>{c.campaign_id}</a> · {c.file_name} · {new Date(c.created_at).toLocaleString()} · {c.metrics.confirmed}/{c.metrics.invites} confirmed</li>
            ))}
          </ul>
        </section>
      )}

      <footer className="small muted">
        API: <code>POST /api/campaigns</code> (xlsx) · <code>POST /api/reply</code> · <code>POST /api/tick</code> · <code>GET /api/campaigns/:id</code> · <code>GET /api/campaigns/:id/summary</code> · <a href="/api/health">health</a>
      </footer>
    </div>
  );
}
