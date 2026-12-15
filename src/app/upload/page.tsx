"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { Shell, say } from "../ui";

type Fail = { ok: false; error: string; errors?: string[]; manager_notified?: { to: string; subject: string; delivery: string }[] };

export default function UploadPage() {
  const router = useRouter();
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [fail, setFail] = useState<Fail | null>(null);
  const [fast, setFast] = useState(false);
  const [style, setStyle] = useState<"firm" | "standard">("standard");
  const [over, setOver] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  async function upload() {
    if (!file) return;
    setBusy(true); setFail(null);
    const fd = new FormData();
    fd.append("file", file);
    fd.append("negotiation", style);
    if (fast) { fd.append("reminder_after_min", "2"); fd.append("no_response_after_min", "2"); fd.append("deadline_min", "10"); }
    try {
      const j = await fetch("/api/campaigns", { method: "POST", body: fd }).then((r) => r.json());
      if (!j.ok) setFail(j);
      else { say(`Outreach started: ${j.invites.length} offers sent`); router.push(`/campaigns/${j.campaign_id}`); }
    } catch (e) { setFail({ ok: false, error: (e as Error).message }); }
    finally { setBusy(false); }
  }

  return (
    <Shell crumbs={<><Link href="/">Home</Link> <span>›</span> <b>New campaign</b></>}>
      <div className="grid g-main">
        <section className="card">
          <h2>Start a campaign</h2>
          <p className="sub">Sheets: <b>Creators</b> (creator_id, name, email, niche, standard_fee, max_fee) and <b>Invitations</b> (invite_id, creator_id, campaign, deliverables, post_deadline, manager_email).</p>
          <div className={`drop ${over ? "over" : ""}`} onClick={() => fileRef.current?.click()}
            onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)}
            onDrop={(e) => { e.preventDefault(); setOver(false); const f = e.dataTransfer.files?.[0]; if (f) { setFile(f); setFail(null); } }}
            role="button" tabIndex={0} onKeyDown={(e) => { if (e.key === "Enter") fileRef.current?.click(); }} aria-label="Choose roster file">
            <input ref={fileRef} type="file" accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" onChange={(e) => { setFile(e.target.files?.[0] ?? null); setFail(null); }} aria-label="Roster file" />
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
    </Shell>
  );
}
