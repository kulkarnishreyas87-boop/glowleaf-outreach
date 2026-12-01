"use client";

import Link from "next/link";
import { use } from "react";
import { CampaignPage, Donut, Kpi, STATUS, inr, say, when } from "../../ui";

export default function Overview({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  return (
    <CampaignPage id={id}>
      {({ view: v, counts }) => {
        const m = v!.metrics;
        const closed = (m.invites ?? 0) - (m.pending ?? 0);
        const budgetMax = v!.invites.filter((r) => r.status === "CONFIRMED").reduce((s, r) => s + r.max_fee, 0);
        return (
          <>
            <div className="kpis mb">
              <Kpi icon="✉" value={m.invites} label="Creators invited" color="var(--info)" />
              <Kpi icon="✓" value={m.confirmed} label="Confirmed" color="var(--ok)" />
              <Kpi icon="!" value={m.awaiting_approval ?? 0} label="Waiting for your approval" color="var(--warn)" />
              <Kpi icon="↗" value={<Link href={`/campaigns/${id}/approvals`} style={{ color: "inherit" }}>{m.escalated}</Link>} label="Escalated to you (resolve →)" color="var(--esc)" />
              <Kpi icon="✕" value={(m.declined ?? 0) + (m.no_response ?? 0)} label="Declined / no response" color="var(--bad)" />
              <Kpi icon="₹" value={inr(m.spend_confirmed)} label="Confirmed spend" color="var(--brand-3)" />
            </div>
            {(m.awaiting_approval ?? 0) > 0 && (
              <Link href={`/campaigns/${id}/approvals`} className="card mb" style={{ display: "block", borderColor: "var(--warn)", borderWidth: 2, textDecoration: "none", color: "inherit" }}>
                <b>⚑ {m.awaiting_approval} negotiation move{m.awaiting_approval === 1 ? "" : "s"} waiting for your approval →</b>
                <div className="small muted">Nothing goes to these creators until you decide.</div>
              </Link>
            )}
            <div className="grid g-main">
              <section className="card">
                <h2>Where every creator stands</h2>
                <p className="sub">{closed} of {m.invites} accounted for{v!.summary_sent_at ? " · summary sent" : ""}</p>
                <div className="donut-wrap">
                  <Donut total={m.invites ?? 0} center={`${closed}/${m.invites}`} parts={STATUS.map((s) => ({ value: counts[s.key] ?? 0, color: s.color }))} />
                  <div className="legend">{STATUS.map((s) => <div key={s.key}><i style={{ background: s.color }} />{s.label} <b>{counts[s.key] ?? 0}</b></div>)}</div>
                </div>
                <div className="meter-label"><span>Spend vs approved max (confirmed deals)</span><b>{inr(m.spend_confirmed)} / {inr(budgetMax)}</b></div>
                <div className="bar"><div style={{ width: `${budgetMax ? Math.min(100, ((m.spend_confirmed ?? 0) / budgetMax) * 100) : 0}%`, background: "var(--grad)" }} /></div>
                <div className="meter-label"><span>Deals above approved max</span><b style={{ color: m.deals_above_max ? "var(--bad)" : "var(--ok)" }}>{m.deals_above_max}</b></div>
              </section>
              <section className="card">
                <div className="card-head" style={{ marginBottom: 8 }}>
                  <h2>Creator outreach summary</h2>
                  {v!.summary_sent_at ? <span className="pill CONFIRMED">Sent {when(v!.summary_sent_at)}</span> : <span className="pill PENDING">Waiting</span>}
                </div>
                <pre className="summary">{v!.summary_lines.join("\n")}</pre>
                <div className="row" style={{ marginTop: 10 }}>
                  <button className="btn btn-ghost btn-sm" onClick={() => { navigator.clipboard?.writeText(v!.summary_lines.join("\n")); say("Summary copied"); }}>⧉ Copy</button>
                  <a className="btn btn-ghost btn-sm" href={`/api/campaigns/${id}/summary`} target="_blank" rel="noreferrer">Plain text ↗</a>
                  <Link className="btn btn-ghost btn-sm" href={`/campaigns/${id}/creators`}>Creators →</Link>
                </div>
              </section>
            </div>
          </>
        );
      }}
    </CampaignPage>
  );
}
