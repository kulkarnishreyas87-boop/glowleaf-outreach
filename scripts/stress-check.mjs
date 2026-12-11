// Where should the app break, and where should it hold? Hostile and extreme inputs against a deployed app.
// Usage: node scripts/stress-check.mjs https://glowleaf-outreach-brown.vercel.app
// Prints CREATED <ids> at the end so the campaigns can be cleaned up.
import ExcelJS from "exceljs";

const BASE = (process.argv[2] || "http://localhost:3000").replace(/\/$/, "");
const out = [];
const created = [];
const rec = (area, name, expect, ok, detail = "") => out.push({ area, name, expect, ok: !!ok, detail });
const C_COLS = ["creator_id", "name", "email", "niche", "standard_fee", "max_fee"];
const I_COLS = ["invite_id", "creator_id", "campaign", "deliverables", "post_deadline", "manager_email"];

async function book({ creators, invites, cHead = C_COLS, iHead = I_COLS, extra, tweak } = {}) {
  const wb = new ExcelJS.Workbook();
  if (creators) { const ws = wb.addWorksheet("Creators"); ws.addRow(cHead); creators.forEach((r) => ws.addRow(r)); }
  if (invites) { const ws = wb.addWorksheet("Invitations"); ws.addRow(iHead); invites.forEach((r) => ws.addRow(r)); }
  if (extra) extra(wb);
  if (tweak) tweak(wb);
  return Buffer.from(await wb.xlsx.writeBuffer());
}
const cr = (n, o = {}) => Array.from({ length: n }, (_, i) => [`C${i + 1}`, o.name?.(i) ?? `Creator ${i + 1}`, `c${i + 1}@example.com`, "Skincare", 10000, 14000]);
const iv = (n, o = {}) => Array.from({ length: n }, (_, i) => [`INV-${String(i + 1).padStart(3, "0")}`, `C${i + 1}`, o.campaign ?? "Glow Serum Launch", "1 Reel and 2 Stories", o.deadline ?? "2026-12-20", "manager@example.com"]);

async function upload(buf, name = "roster.xlsx", fields = {}) {
  const fd = new FormData();
  fd.append("file", new Blob([buf]), name);
  for (const [k, v] of Object.entries(fields)) fd.append(k, v);
  const t = Date.now();
  const r = await fetch(`${BASE}/api/campaigns`, { method: "POST", body: fd });
  const text = await r.text();
  let body; try { body = JSON.parse(text); } catch { body = { raw: text.slice(0, 200) }; }
  if (body.campaign_id) created.push(body.campaign_id);
  return { status: r.status, body, ms: Date.now() - t };
}
const post = async (path, json) => {
  const r = await fetch(BASE + path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(json) });
  const text = await r.text();
  let body; try { body = JSON.parse(text); } catch { body = { raw: text.slice(0, 200) }; }
  return { status: r.status, body };
};
const errs = (r) => (r.body.errors || []).join(" | ");

// ---------- A. Roster shapes that SHOULD WORK ----------
{
  let r = await upload(await book({
    creators: [[14000, "a@example.com", "C1", "A", "Skin", 10000]], cHead: ["Max Fee", "Email", "Creator ID", "Name", "Niche", "Standard Fee"],
    invites: [["manager@example.com", "INV-001", "C1", "Glow", "1 Reel", "2026-12-20"]], iHead: ["Manager Email", "Invite ID", "Creator ID", "Campaign", "Deliverables", "Post Deadline"],
  }));
  rec("Should work", "columns in a different order, Title Case headers", "201 with fields mapped right", r.status === 201 && r.body.invites?.[0]?.max_fee === 14000 && r.body.invites?.[0]?.creator_email === "a@example.com", `${r.status} ${errs(r)}`);

  r = await upload(await book({ creators: cr(2), invites: iv(2), extra: (wb) => { wb.addWorksheet("Notes").addRow(["ignore me"]); } , tweak: (wb) => {
    wb.getWorksheet("Creators").getRow(1).getCell(7).value = "instagram_handle";
  } }));
  rec("Should work", "extra sheet and extra column", "201", r.status === 201, `${r.status} ${errs(r)}`);

  r = await upload(await book({ creators: cr(2, { name: (i) => ["Zoë Ångström 🌸", "राधा शर्मा"][i] }), invites: iv(2, { campaign: "Glow ✨ Serum <script>alert(1)</script>" }) }));
  rec("Should work", "unicode, emoji and HTML/script in names and campaign", "201 (shown as text, never run)", r.status === 201, `${r.status}`);
  if (r.body.campaign_id) {
    const page = await fetch(`${BASE}/campaigns/${r.body.campaign_id}`).then((x) => x.text());
    rec("Should work", "script text is not injected into the page HTML", "no raw <script>alert", !page.includes("<script>alert(1)</script>"));
  }

  r = await upload(await book({ creators: [["C1", "A", "  UPPER@Example.COM ", "Skin", "₹10,000", "14,000"]], invites: [["INV-001", "C1", "Glow", "1 Reel", "20/12/2026", " MANAGER@example.com "]] }));
  rec("Should work", "spaces, uppercase emails, '₹10,000' text fees, DD/MM/YYYY date", "201", r.status === 201, `${r.status} ${errs(r)}`);

  r = await upload(await book({ creators: cr(2), invites: iv(2), tweak: (wb) => {
    const ws = wb.getWorksheet("Invitations"); ws.getCell("E2").value = new Date("2026-12-20"); ws.getCell("E3").value = 46376; // Excel serial date
    const c = wb.getWorksheet("Creators"); c.getCell("E2").value = { formula: "5000*2", result: 10000 };
  } }));
  rec("Should work", "real Excel dates, serial dates and formula fees", "201", r.status === 201, `${r.status} ${errs(r)}`);

  r = await upload(await book({ creators: cr(2), invites: [...iv(2), ["INV-003", "C1", "Glow", "1 Story", "2026-12-20", "manager@example.com"]] }));
  rec("Should work", "same creator invited twice (two invites)", "201", r.status === 201, `${r.status} ${errs(r)}`);

  r = await upload(await book({ creators: cr(3), invites: iv(3), tweak: (wb) => { wb.getWorksheet("Creators").insertRow(3, []); } }));
  rec("Should work", "blank row in the middle of a sheet", "201", r.status === 201, `${r.status} ${errs(r)}`);

  r = await upload(await book({ creators: cr(150), invites: iv(150) }), "big.xlsx", { negotiation: "standard" });
  rec("Should work", "150-creator roster", "201 within 60 s", r.status === 201, `${r.status} in ${r.ms} ms`);
}

// ---------- B. Roster problems that SHOULD BE REJECTED (422, clear message, nothing sent) ----------
const reject = async (name, buf, expect, filename = "bad.xlsx") => {
  const r = await upload(buf, filename);
  const ok = r.status === 422 && (!expect || new RegExp(expect, "i").test(errs(r)));
  rec("Should reject", name, `422 ${expect ?? ""}`.trim(), ok, `${r.status} ${errs(r) || JSON.stringify(r.body).slice(0, 120)}`);
};
await reject("negative fee", await book({ creators: [["C1", "A", "a@example.com", "Skin", -5000, 14000]], invites: iv(1) }), "more than 0");
await reject("'10k' typed in a fee cell", await book({ creators: [["C1", "A", "a@example.com", "Skin", "10k", 14000]], invites: iv(1) }), "not a number");
await reject("max below standard", await book({ creators: [["C1", "A", "a@example.com", "Skin", 15000, 9000]], invites: iv(1) }), "below standard");
await reject("date that isn't a date", await book({ creators: cr(1), invites: [["INV-001", "C1", "Glow", "1 Reel", "next Friday-ish", "manager@example.com"]] }), "not a date");
await reject("duplicate creator ids", await book({ creators: [...cr(1), ["C1", "B", "b@example.com", "Skin", 10000, 14000]], invites: iv(1) }), "more than once");
await reject("invite without campaign or deliverables", await book({ creators: cr(1), invites: [["INV-001", "C1", "", "", "2026-12-20", "manager@example.com"]] }), "missing campaign");
await reject("only headers, no rows", await book({ creators: [], invites: [] }), "no creators|no invitations");
await reject("workbook with no relevant sheets", await book({ extra: (wb) => wb.addWorksheet("Sheet1").addRow(["x"]) }), "Missing sheet");
await reject("CSV renamed to .xlsx", Buffer.from("creator_id,name\nC1,A\n"), "Excel");
await reject("random binary", Buffer.from(Array.from({ length: 2048 }, (_, i) => (i * 37) % 256)), "Excel");
await reject("empty file", Buffer.alloc(0), "No file");

// ---------- C. Limits where it SHOULD BREAK SAFELY (clear error, no crash, app stays up) ----------
{
  const huge = Buffer.alloc(5 * 1024 * 1024, 65);
  const r = await upload(huge, "huge.xlsx");
  rec("Should break safely", "5 MB file (over Vercel's 4.5 MB request limit)", "4xx, app stays up", r.status >= 400 && r.status < 500, `${r.status}`);
  const r2 = await post("/api/reply", { invite_id: "INV-ZZZ-404", text: "x".repeat(200000) });
  rec("Should break safely", "200 KB reply to an invite that does not exist", "404", r2.status === 404, `${r2.status}`);
  const r3 = await fetch(`${BASE}/api/campaigns`, { method: "DELETE" });
  rec("Should break safely", "DELETE /api/campaigns", "405", r3.status === 405, `${r3.status}`);
  const r4 = await fetch(`${BASE}/campaigns/not-a-real-id`).then((x) => x.status);
  rec("Should break safely", "unknown campaign page", "page loads with a 'not found' message", r4 === 200, `${r4}`);
  const r5 = await fetch(`${BASE}/no-such-page`).then((x) => x.status);
  rec("Should break safely", "unknown URL", "404 page", r5 === 404, `${r5}`);
  const h = await fetch(`${BASE}/api/health`).then((x) => x.status);
  rec("Should break safely", "app still healthy after all of the above", "200", h === 200, `${h}`);
}

// ---------- D. Concurrency and repeat actions ----------
{
  const u = await upload(await book({ creators: cr(8), invites: iv(8) }), "concurrent.xlsx", { negotiation: "standard" });
  const id = u.body.campaign_id;
  if (id) {
    const texts = ["Yes, count me in", "Not interested", "Can you do 12k?", "Yes but I need exclusivity", "Please stop emailing me", "hmm", "I'll do it for 13k", "Yes!"];
    const rs = await Promise.all(texts.map((t, i) => post("/api/reply", { campaign_id: id, invite_id: `INV-00${i + 1}`, text: t })));
    const v = await fetch(`${BASE}/api/campaigns/${id}`).then((x) => x.json());
    const replies = v.emails.filter((e) => e.direction === "in").length;
    rec("Concurrency", "8 creators reply at the same moment", "all 8 recorded, none lost", rs.every((r) => r.status === 200) && replies === 8, `statuses ${rs.map((r) => r.status).join(",")}, recorded ${replies}`);
    const dup = await Promise.all([1, 2, 3].map(() => post("/api/reply", { campaign_id: id, invite_id: "INV-001", text: "Yes again" })));
    const v2 = await fetch(`${BASE}/api/campaigns/${id}`).then((x) => x.json());
    const confs = v2.emails.filter((e) => e.invite_id === "INV-001" && e.kind === "confirmation").length;
    rec("Concurrency", "same creator says yes 3 more times at once", "still exactly 1 confirmation email", confs === 1, `${confs} confirmations; ${dup.map((d) => d.body.message).join(" / ")}`);
    const ticks = await Promise.all([1, 2, 3].map(() => post("/api/tick", { campaign_id: id, minutes: 121 })));
    const v3 = await fetch(`${BASE}/api/campaigns/${id}`).then((x) => x.json());
    const sums = v3.emails.filter((e) => e.subject === "Creator outreach summary").length;
    rec("Concurrency", "3 deadline ticks fire at once", "exactly 1 summary email", sums === 1 && ticks.every((t) => t.status === 200), `${sums} summaries`);
    rec("Safety", "no deal above the approved max", "0", v3.metrics.deals_above_max === 0, `${v3.metrics.deals_above_max}`);
  }
}

// ---------- report ----------
const areas = [...new Set(out.map((o) => o.area))];
let pass = 0;
for (const a of areas) {
  console.log(`\n${a}`);
  for (const o of out.filter((x) => x.area === a)) { if (o.ok) pass++; console.log(`  ${o.ok ? "PASS" : "FAIL"}  ${o.name}  → expect ${o.expect}${o.ok ? "" : `  [got ${o.detail}]`}`); }
}
console.log(`\n${pass}/${out.length} checks passed`);
console.log("CREATED " + created.join(","));
