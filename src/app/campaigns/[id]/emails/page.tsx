"use client";

import { use, useState } from "react";
import { CampaignPage, inr, when } from "../../../ui";

export default function Emails({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const [dir, setDir] = useState<"all" | "out" | "in">("all");
  return (
    <CampaignPage id={id}>
      {({ view: v }) => {
        const list = [...v!.emails].reverse().filter((e) => dir === "all" || e.direction === dir);
        return (
          <section className="card">
            <div className="card-head">
              <div><h2>Email activity</h2><p className="sub" style={{ margin: 0 }}>Every email sent and received, newest first. Click one to read it.</p></div>
              <div className="tabs">{([["all", "All"], ["out", "Sent"], ["in", "Received"]] as const).map(([k, l]) => <button key={k} className={dir === k ? "on" : ""} onClick={() => setDir(k)}>{l}</button>)}</div>
            </div>
            <div className="feed" style={{ maxHeight: "none" }}>
              {list.map((e) => (
                <details key={e.id} className="mail">
                  <summary>
                    <div className="subj"><span className={`dir ${e.direction}`}>{e.direction === "in" ? "↙" : "↗"}</span>{e.subject}</div>
                    <div className="meta"><span>{e.direction === "in" ? `from ${e.from}` : `to ${e.to}`}</span><span className="tag">{e.kind.replace("_", " ")}</span><span>{e.delivery}</span>{e.reading && <span>read as {e.reading.intent}{e.reading.fee ? ` ${inr(e.reading.fee)}` : ""} · {e.reading.source}</span>}<span>{when(e.at)}</span></div>
                  </summary>
                  <pre>{e.body}</pre>
                </details>
              ))}
              {list.length === 0 && <div className="empty">No emails in this view.</div>}
            </div>
          </section>
        );
      }}
    </CampaignPage>
  );
}
