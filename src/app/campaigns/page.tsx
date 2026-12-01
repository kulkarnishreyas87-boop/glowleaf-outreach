"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { CampaignCard, Shell, useRecent } from "../ui";

export default function CampaignsPage() {
  const router = useRouter();
  const recent = useRecent();
  const [show, setShow] = useState<"all" | "live" | "done" | "approval">("all");
  useEffect(() => {
    const q = new URLSearchParams(window.location.search).get("show");
    if (q === "live" || q === "done" || q === "approval") setShow(q);
  }, []);
  const list = (recent ?? []).filter((c) => show === "all" || (show === "live" ? !c.all_closed : show === "done" ? c.all_closed : !!c.metrics.awaiting_approval));
  return (
    <Shell crumbs={<><Link href="/">Home</Link> <span>›</span> <b>Campaigns</b></>}>
      <section className="card">
        <div className="card-head">
          <div><h2>All campaigns</h2><p className="sub" style={{ margin: 0 }}>The 20 most recent uploads.</p></div>
          <div className="row">
            <div className="tabs">
              {([["all", "All"], ["live", "Live"], ["approval", "Needs approval"], ["done", "Done"]] as const).map(([k, l]) => <button key={k} className={show === k ? "on" : ""} onClick={() => setShow(k)}>{l}</button>)}
            </div>
            <Link className="btn btn-primary btn-sm" href="/upload">+ New campaign</Link>
          </div>
        </div>
        {recent === null ? <div className="empty">Loading…</div> : list.length === 0 ? (
          <div className="empty">Nothing here yet. <Link href="/upload">Upload a roster</Link>.</div>
        ) : (
          <div className="grid g-3">{list.map((c) => <CampaignCard key={c.campaign_id} c={c} onOpen={() => router.push(`/campaigns/${c.campaign_id}`)} />)}</div>
        )}
      </section>
    </Shell>
  );
}
