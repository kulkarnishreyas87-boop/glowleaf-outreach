"use client";

import { use, useState } from "react";
import { CampaignPage, ResolvePanel, STATUS, colorFor, inr, initials, say } from "../../../ui";

export default function Creators({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const [filter, setFilter] = useState("ALL");
  const [replyFor, setReplyFor] = useState<string | null>(null);
  const [text, setText] = useState("");
  const [resolveFor, setResolveFor] = useState<string | null>(null);
  return (
    <CampaignPage id={id}>
      {({ view: v, counts, busy, post }) => {
        const approvals = v!.invites.filter((r) => r.approval).length;
        const shown = v!.invites.filter((r) => filter === "ALL" || (filter === "APPROVAL" ? !!r.approval : r.status === filter));
        const send = async (inv: string) => {
          const j = await post("/api/reply", { invite_id: inv, text });
          say(`${inv}: ${j.note ?? j.message ?? j.error}`);
          setText(""); setReplyFor(null);
        };
        return (
          <section className="card">
            <div className="card-head">
              <div><h2>Creators</h2><p className="sub" style={{ margin: 0 }}>Use “Reply as creator” to play a creator in a demo.</p></div>
              <div className="tabs" role="tablist">
                {[["ALL", `All ${v!.invites.length}`], ["APPROVAL", `Approval ${approvals}`], ...STATUS.map((s) => [s.key, `${s.label} ${counts[s.key] ?? 0}`])].map(([k, l]) => (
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
                            <textarea autoFocus placeholder={`Reply as ${r.creator_name}, e.g. "Can you do 13k?"`} value={text} onChange={(e) => setText(e.target.value)} />
                            <div className="row" style={{ marginTop: 6 }}><button className="btn btn-primary btn-sm" disabled={busy || !text.trim()} onClick={() => send(r.invite_id)}>Send reply</button><button className="btn btn-ghost btn-sm" onClick={() => setReplyFor(null)}>Cancel</button></div>
                          </div>
                        )}
                        {resolveFor === r.invite_id && r.status === "ESCALATED" && (
                          <ResolvePanel r={r} busy={busy} closed={!!v!.summary_sent_at} post={post} onDone={() => setResolveFor(null)} onCancel={() => setResolveFor(null)} />
                        )}
                      </td>
                      <td>
                        {r.status === "PENDING" && replyFor !== r.invite_id && <button className="btn btn-ghost btn-sm" onClick={() => { setReplyFor(r.invite_id); setText(""); }}>↩ Reply as creator</button>}
                        {r.status === "ESCALATED" && resolveFor !== r.invite_id && <button className="btn btn-esc btn-sm" onClick={() => setResolveFor(r.invite_id)}>⚖ Resolve</button>}
                      </td>
                    </tr>
                  ))}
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
