"use client";

import { use, useEffect, useState } from "react";
import { CampaignPage, ResolvePanel, STATUS, colorFor, inr, initials, say, when } from "../../../ui";

const FILTERS = ["ALL", "APPROVAL", ...STATUS.map((s) => s.key)];

export default function Creators({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const [filter, setFilterState] = useState("ALL");
  const [replyFor, setReplyFor] = useState<string | null>(null);
  const [text, setText] = useState("");
  const [resolveFor, setResolveFor] = useState<string | null>(null);

  // Dashboard tiles link here with ?status=CONFIRMED etc.
  useEffect(() => {
    const s = (new URLSearchParams(window.location.search).get("status") || "ALL").toUpperCase();
    setFilterState(FILTERS.includes(s) ? s : "ALL");
  }, []);
  const setFilter = (f: string) => {
    setFilterState(f);
    const url = f === "ALL" ? window.location.pathname : `${window.location.pathname}?status=${f}`;
    window.history.replaceState(null, "", url);
  };

  return (
    <CampaignPage id={id}>
      {({ view: v, counts, busy, post }) => {
        const approvals = v!.invites.filter((r) => r.approval).length;
        const shown = v!.invites.filter((r) => filter === "ALL" || (filter === "APPROVAL" ? !!r.approval : r.status === filter));
        const silent = v!.invites.filter((r) => r.status === "NO_RESPONSE");
        const label = filter === "ALL" ? "All creators" : filter === "APPROVAL" ? "Waiting for your approval" : STATUS.find((s) => s.key === filter)?.label ?? filter;
        const send = async (inv: string) => {
          const j = await post("/api/reply", { invite_id: inv, text });
          say(`${inv}: ${j.note ?? j.message ?? j.error}`);
          setText(""); setReplyFor(null);
        };
        const remind = async (inv: string) => {
          const j = await post("/api/resolve", { invite_id: inv, action: "remind" });
          say(`${inv}: ${j.message ?? j.error}`);
        };
        const remindAll = async () => {
          let ok = 0;
          for (const r of silent) { const j = await post("/api/resolve", { invite_id: r.invite_id, action: "remind" }); if (j.ok) ok++; }
          say(`Reminder sent to ${ok} of ${silent.length} creators with no response`);
        };
        return (
          <section className="card">
            <div className="card-head">
              <div><h2>{label} <span className="muted">({shown.length})</span></h2><p className="sub" style={{ margin: 0 }}>Use “Reply as creator” to play a creator in a demo.</p></div>
              <div className="tabs" role="tablist">
                {[["ALL", `All ${v!.invites.length}`], ["APPROVAL", `Approval ${approvals}`], ...STATUS.map((s) => [s.key, `${s.label} ${counts[s.key] ?? 0}`])].map(([k, l]) => (
                  <button key={k} className={filter === k ? "on" : ""} onClick={() => setFilter(k)} role="tab" aria-selected={filter === k}>{l}</button>
                ))}
              </div>
            </div>
            {(filter === "NO_RESPONSE" || filter === "ALL") && silent.length > 0 && (
              <div className="approval" style={{ marginBottom: 12, borderColor: "color-mix(in srgb, var(--idle) 40%, var(--line))", background: "var(--idle-bg)" }}>
                <div className="row" style={{ justifyContent: "space-between" }}>
                  <span className="small"><b>{silent.length} creator{silent.length === 1 ? "" : "s"} never replied.</b> Send a follow-up reminder; if they answer, they&apos;re reopened and negotiated as usual.</span>
                  <button className="btn btn-remind btn-sm" disabled={busy} onClick={remindAll}>✉ Remind all {silent.length}</button>
                </div>
              </div>
            )}
            <div className="tw">
              <table>
                <thead><tr><th>Creator</th><th>Invite</th><th>Status</th><th>Fee</th><th>On table</th><th>What happened</th><th></th></tr></thead>
                <tbody>
                  {shown.map((r) => {
                    const canReply = r.status === "PENDING" || (r.status === "NO_RESPONSE" && !!r.nudged_at);
                    return (
                      <tr key={r.invite_id}>
                        <td><div className="who"><span className="avatar" style={{ background: colorFor(r.creator_name) }}>{initials(r.creator_name)}</span><div><b>{r.creator_name}</b><div className="small muted">{r.creator_email}</div></div></div></td>
                        <td><code>{r.invite_id}</code></td>
                        <td><span className={`pill ${r.approval ? "APPROVAL" : r.status}`}>{r.approval ? "APPROVAL" : r.status.replace("_", " ")}</span></td>
                        <td><b>{inr(r.fee)}</b></td>
                        <td className="small">{inr(r.offered_fee)}<div className="muted">std {inr(r.standard_fee)} · max {inr(r.max_fee)}</div></td>
                        <td className="small" style={{ minWidth: 220 }}>{r.reason}{r.nudged_at && <div className="muted">Reminded {when(r.nudged_at)}</div>}
                          {replyFor === r.invite_id && (
                            <div style={{ marginTop: 8 }}>
                              <textarea autoFocus placeholder={`Reply as ${r.creator_name}, e.g. "Can you do 13k?"`} value={text} onChange={(e) => setText(e.target.value)} />
                              <div className="row" style={{ marginTop: 6 }}><button className="btn btn-primary btn-sm" disabled={busy || !text.trim()} onClick={() => send(r.invite_id)}>Send reply</button><button className="btn btn-ghost btn-sm" onClick={() => setReplyFor(null)}>Cancel</button></div>
                            </div>
                          )}
                          {resolveFor === r.invite_id && r.status === "ESCALATED" && (
                            <ResolvePanel r={r} busy={busy} closed={!!v!.summary_sent_at} post={post} onDone={() => setResolveFor(null)} onCancel={() => setResolveFor(null)} />
                          )}
                        </td>
                        <td>
                          <div className="grid" style={{ gap: 6 }}>
                            {r.status === "NO_RESPONSE" && <button className="btn btn-remind btn-sm" disabled={busy} onClick={() => remind(r.invite_id)}>✉ {r.nudged_at ? "Remind again" : "Send reminder"}</button>}
                            {canReply && replyFor !== r.invite_id && <button className="btn btn-ghost btn-sm" onClick={() => { setReplyFor(r.invite_id); setText(""); }}>↩ Reply as creator</button>}
                            {r.status === "ESCALATED" && resolveFor !== r.invite_id && <button className="btn btn-esc btn-sm" onClick={() => setResolveFor(r.invite_id)}>⚖ Resolve</button>}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                  {shown.length === 0 && <tr><td colSpan={7} className="empty">Nothing in this view.</td></tr>}
                </tbody>
              </table>
            </div>
          </section>
        );
      }}
    </CampaignPage>
  );
}
