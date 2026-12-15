"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo } from "react";
import { CampaignCard, Kpi, Shell, inr, useRecent } from "./ui";

export default function Dashboard() {
  const router = useRouter();
  const recent = useRecent();

  // Old links (/?c=<id>) open the campaign page.
  useEffect(() => {
    const c = new URLSearchParams(window.location.search).get("c");
    if (c) router.replace(`/campaigns/${c}`);
  }, [router]);

  const t = useMemo(() => (recent ?? []).reduce((a, c) => ({
    campaigns: a.campaigns + 1, invites: a.invites + (c.metrics.invites || 0), confirmed: a.confirmed + (c.metrics.confirmed || 0),
    spend: a.spend + (c.metrics.spend_confirmed || 0), approvals: a.approvals + (c.metrics.awaiting_approval || 0), above: a.above + (c.metrics.deals_above_max || 0),
  }), { campaigns: 0, invites: 0, confirmed: 0, spend: 0, approvals: 0, above: 0 }), [recent]);
  const needApproval = (recent ?? []).filter((c) => c.metrics.awaiting_approval);

  return (
    <Shell>
      <section className="hero">
        <h1>Lock creator deals in hours, not days</h1>
        <p>Upload the campaign roster. Every creator gets their offer, replies are read and negotiated within your approved limits, tough moves wait for your approval, and you get one summary when everyone is accounted for.</p>
        <div className="steps">
          <div className="step"><b>1 · Upload</b>Roster is checked first. Errors stop everything.</div>
          <div className="step"><b>2 · Offer</b>Each creator gets the standard fee by email.</div>
          <div className="step"><b>3 · Negotiate</b>Agrees up to your approved max, one final offer, then a polite no. Optional firm mode waits for your approval.</div>
          <div className="step"><b>4 · Report</b>One summary: confirmed, declined, escalated, no response.</div>
        </div>
        <div className="row">
          <Link className="btn btn-ghost" href="/upload">⬆ Start a new campaign</Link>
          <Link className="btn btn-ghost" href="/campaigns">☰ View all campaigns</Link>
        </div>
      </section>

      <div className="kpis mb">
        <Kpi icon="▦" value={t.campaigns} label="Recent campaigns" href="/campaigns" color="var(--brand-2)" />
        <Kpi icon="✉" value={t.invites} label="Creators invited" href="/campaigns" color="var(--info)" />
        <Kpi icon="✓" value={t.confirmed} label="Deals confirmed" href="/campaigns?show=done" color="var(--ok)" />
        <Kpi icon="₹" value={inr(t.spend)} label="Confirmed spend" href="/campaigns" color="var(--brand-3)" />
        <Kpi icon="!" value={t.approvals} label="Waiting for your approval" href="/campaigns?show=approval" color="var(--warn)" />
        <Kpi icon="⛨" value={t.above} label="Deals above approved max" href="/campaigns" color="var(--bad)" />
      </div>

      {needApproval.length > 0 && (
        <section className="card mb" style={{ borderColor: "var(--warn)", borderWidth: 2 }}>
          <h2>⚑ Needs your decision</h2>
          <p className="sub">Creators negotiating hard. Nothing goes to them until you approve.</p>
          <div className="row">
            {needApproval.map((c) => <Link key={c.campaign_id} className="btn btn-ghost btn-sm" href={`/campaigns/${c.campaign_id}/approvals`}>{c.file_name} · {c.metrics.awaiting_approval} to approve →</Link>)}
          </div>
        </section>
      )}

      <section className="card">
        <div className="card-head">
          <div><h2>Recent campaigns</h2><p className="sub" style={{ margin: 0 }}>Open one to see its dashboard.</p></div>
          <Link className="btn btn-ghost btn-sm" href="/campaigns">See all →</Link>
        </div>
        {recent === null ? <div className="empty">Loading…</div> : recent.length === 0 ? (
          <div className="empty">No campaigns yet. <Link href="/upload">Upload a roster</Link> to start.</div>
        ) : (
          <div className="grid g-3">{recent.slice(0, 6).map((c) => <CampaignCard key={c.campaign_id} c={c} onOpen={() => router.push(`/campaigns/${c.campaign_id}`)} />)}</div>
        )}
      </section>
    </Shell>
  );
}
