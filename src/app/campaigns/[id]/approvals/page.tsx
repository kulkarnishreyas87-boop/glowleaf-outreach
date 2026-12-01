"use client";

import Link from "next/link";
import { use } from "react";
import { ApprovalCard, CampaignPage, say } from "../../../ui";

export default function Approvals({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  return (
    <CampaignPage id={id}>
      {({ view: v, busy, post }) => {
        const list = v!.invites.filter((r) => r.approval);
        const decide = async (inv: string, decision: "approve" | "reject") => {
          const j = await post("/api/approve", { invite_id: inv, decision });
          say(`${inv}: ${j.message ?? j.error}`);
        };
        return (
          <section className="card" style={list.length ? { borderColor: "var(--warn)", borderWidth: 2 } : undefined}>
            <h2>⚑ Waiting for your approval ({list.length})</h2>
            <p className="sub">In firm mode, any move that raises the fee, makes the final offer, confirms above the fee on the table, or turns a creator down waits here. Nothing goes to the creator until you decide. Rejecting hands the creator to you (ESCALATED).</p>
            {list.length === 0 ? (
              <div className="empty">Nothing to approve right now. <Link href={`/campaigns/${id}/creators`}>See creators</Link></div>
            ) : list.map((r) => <ApprovalCard key={r.invite_id} r={r} busy={busy} onDecide={(d) => decide(r.invite_id, d)} />)}
          </section>
        );
      }}
    </CampaignPage>
  );
}
