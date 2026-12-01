"use client";

import Link from "next/link";
import { use } from "react";
import { ApprovalCard, CampaignPage, ResolvePanel, colorFor, initials, say } from "../../../ui";

export default function Approvals({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  return (
    <CampaignPage id={id}>
      {({ view: v, busy, post }) => {
        const list = v!.invites.filter((r) => r.approval);
        const escalated = v!.invites.filter((r) => r.status === "ESCALATED");
        const decide = async (inv: string, decision: "approve" | "reject") => {
          const j = await post("/api/approve", { invite_id: inv, decision });
          say(`${inv}: ${j.message ?? j.error}`);
        };
        return (
          <>
            <section className="card mb" style={list.length ? { borderColor: "var(--warn)", borderWidth: 2 } : undefined}>
              <h2>⚑ Waiting for your approval ({list.length})</h2>
              <p className="sub">In firm mode, any move that raises the fee, makes the final offer, confirms above the fee on the table, or turns a creator down waits here. Nothing goes to the creator until you decide. Rejecting hands the creator to you (ESCALATED).</p>
              {list.length === 0 ? (
                <div className="empty">Nothing to approve right now. <Link href={`/campaigns/${id}/creators`}>See creators</Link></div>
              ) : list.map((r) => <ApprovalCard key={r.invite_id} r={r} busy={busy} onDecide={(d) => decide(r.invite_id, d)} />)}
            </section>

            <section className="card" style={escalated.length ? { borderColor: "var(--esc)", borderWidth: 2 } : undefined}>
              <h2>⚖ Escalated to you ({escalated.length})</h2>
              <p className="sub">Creators who asked for something outside the brief (exclusivity, ad rights), or that you chose to handle. Confirm, decline, message them, or hand them back to automation. Confirmed fees can never go above the approved max.</p>
              {escalated.length === 0 ? <div className="empty">No escalations.</div> : escalated.map((r) => (
                <div key={r.invite_id} style={{ marginTop: 12 }}>
                  <div className="who">
                    <span className="avatar" style={{ background: colorFor(r.creator_name) }}>{initials(r.creator_name)}</span>
                    <div><b>{r.creator_name}</b> <code className="muted">{r.invite_id}</code><div className="small muted">{r.creator_email} · {r.deliverables}</div></div>
                  </div>
                  <ResolvePanel r={r} busy={busy} closed={!!v!.summary_sent_at} post={post} />
                </div>
              ))}
            </section>
          </>
        );
      }}
    </CampaignPage>
  );
}
