import ExcelJS from "exceljs";
import type { Creator, Invitation, ValidationIssue } from "./types";
import { parseFeeCell } from "./money";

export const CREATOR_COLS = ["creator_id", "name", "email", "niche", "standard_fee", "max_fee"] as const;
export const INVITE_COLS = ["invite_id", "creator_id", "campaign", "deliverables", "post_deadline", "manager_email"] as const;

const EMAIL_RE = /^[^\s@<>(),;:"]+@[^\s@<>(),;:"]+\.[A-Za-z]{2,}$/;

export type RosterResult =
  | { ok: true; creators: Creator[]; invitations: Invitation[]; managerEmails: string[] }
  | { ok: false; issues: ValidationIssue[]; managerEmails: string[] };

function norm(s: unknown): string {
  return String(s ?? "").trim().toLowerCase().replace(/[\s\-]+/g, "_");
}

/** Any Excel cell value to plain text. */
function cellText(v: unknown): string {
  if (v === null || v === undefined) return "";
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  if (typeof v === "object") {
    const o = v as Record<string, unknown>;
    if ("result" in o) return cellText(o.result);
    if ("text" in o && typeof o.text === "string") return o.text.trim();
    if ("richText" in o && Array.isArray(o.richText)) return (o.richText as { text: string }[]).map((t) => t.text).join("").trim();
    if ("hyperlink" in o) return String(o.hyperlink).replace(/^mailto:/i, "").trim();
    return "";
  }
  return String(v).trim();
}

function cellRaw(v: unknown): unknown {
  if (v && typeof v === "object" && !(v instanceof Date)) {
    const o = v as Record<string, unknown>;
    if ("result" in o) return o.result;
    if ("text" in o || "richText" in o) return cellText(v);
  }
  return v;
}

/** Turns post_deadline into YYYY-MM-DD when it is a date (Excel date or common text), else keeps the text. */
function deadlineText(v: unknown): { text: string; valid: boolean } {
  const raw = cellRaw(v);
  if (raw instanceof Date) return { text: raw.toISOString().slice(0, 10), valid: !isNaN(raw.getTime()) };
  if (typeof raw === "number" && raw > 20000 && raw < 80000) {
    // Excel serial date
    const d = new Date(Math.round((raw - 25569) * 86400 * 1000));
    return { text: d.toISOString().slice(0, 10), valid: true };
  }
  const t = cellText(v);
  if (!t) return { text: "", valid: false };
  if (/^\d{4}-\d{1,2}-\d{1,2}/.test(t)) return { text: t.slice(0, 10), valid: !isNaN(Date.parse(t.slice(0, 10))) };
  const dmy = t.match(/^(\d{1,2})[\/.\-](\d{1,2})[\/.\-](\d{4})$/);
  if (dmy) {
    const iso = `${dmy[3]}-${dmy[2].padStart(2, "0")}-${dmy[1].padStart(2, "0")}`;
    return { text: iso, valid: !isNaN(Date.parse(iso)) };
  }
  return { text: t, valid: !isNaN(Date.parse(t)) };
}

type Sheet = { name: string; headers: Map<string, number>; rows: { rowNumber: number; get: (col: string) => unknown }[] };

function readSheet(ws: ExcelJS.Worksheet): Sheet {
  const headers = new Map<string, number>();
  let headerRow = 1;
  // Header is the first non-empty row.
  for (let r = 1; r <= Math.min(ws.rowCount, 10); r++) {
    const row = ws.getRow(r);
    let any = false;
    row.eachCell((c) => { if (cellText(c.value)) any = true; });
    if (any) { headerRow = r; break; }
  }
  ws.getRow(headerRow).eachCell((cell, col) => {
    const key = norm(cellText(cell.value));
    if (key && !headers.has(key)) headers.set(key, col);
  });
  const rows: Sheet["rows"] = [];
  for (let r = headerRow + 1; r <= ws.rowCount; r++) {
    const row = ws.getRow(r);
    let any = false;
    row.eachCell((c) => { if (cellText(c.value)) any = true; });
    if (!any) continue;
    rows.push({ rowNumber: r, get: (col: string) => { const i = headers.get(col); return i ? row.getCell(i).value : undefined; } });
  }
  return { name: ws.name, headers, rows };
}

export async function loadWorkbook(buf: ArrayBuffer | Buffer): Promise<ExcelJS.Workbook | null> {
  try {
    const wb = new ExcelJS.Workbook();
    // exceljs accepts a Buffer; copy so ArrayBuffers work too.
    await wb.xlsx.load(Buffer.from(buf as ArrayBuffer) as unknown as ArrayBuffer);
    return wb;
  } catch {
    return null;
  }
}

/** Checks the roster and returns clean rows, or every problem found. Nothing is sent from here. */
export function validateWorkbook(wb: ExcelJS.Workbook | null): RosterResult {
  const issues: ValidationIssue[] = [];
  if (!wb) {
    return { ok: false, issues: [{ message: "The file could not be read as an Excel workbook (.xlsx). Upload the roster template." }], managerEmails: [] };
  }
  const find = (want: string) => wb.worksheets.find((w) => norm(w.name) === want);
  const cws = find("creators");
  const iws = find("invitations");
  if (!cws) issues.push({ sheet: "Creators", message: "Missing sheet: Creators" });
  if (!iws) issues.push({ sheet: "Invitations", message: "Missing sheet: Invitations" });

  const creators: Creator[] = [];
  const invitations: Invitation[] = [];
  const managerEmails = new Set<string>();

  const creatorById = new Map<string, Creator>();
  if (cws) {
    const s = readSheet(cws);
    const missing = CREATOR_COLS.filter((c) => !s.headers.has(c));
    if (missing.length) issues.push({ sheet: "Creators", message: `Creators sheet is missing column(s): ${missing.join(", ")}` });
    else {
      if (!s.rows.length) issues.push({ sheet: "Creators", message: "Creators sheet has no creators" });
      for (const r of s.rows) {
        const id = cellText(r.get("creator_id"));
        const label = id || `row ${r.rowNumber}`;
        const name = cellText(r.get("name"));
        const email = cellText(r.get("email")).replace(/^mailto:/i, "");
        const niche = cellText(r.get("niche"));
        const std = parseFeeCell(cellRaw(r.get("standard_fee")));
        const max = parseFeeCell(cellRaw(r.get("max_fee")));
        const at = { sheet: "Creators", row: r.rowNumber };
        if (!id) issues.push({ ...at, field: "creator_id", message: `Creators row ${r.rowNumber}: missing creator_id` });
        else if (creatorById.has(id)) issues.push({ ...at, field: "creator_id", message: `Creator ${id} appears more than once` });
        if (!email) issues.push({ ...at, field: "email", message: `Creator ${label} has no email` });
        else if (!EMAIL_RE.test(email)) issues.push({ ...at, field: "email", message: `Creator ${label} has an invalid email: "${email}"` });
        if (std === null) issues.push({ ...at, field: "standard_fee", message: `Creator ${label}: standard_fee is missing or not a number` });
        else if (std <= 0) issues.push({ ...at, field: "standard_fee", message: `Creator ${label}: standard_fee must be more than 0` });
        if (max === null) issues.push({ ...at, field: "max_fee", message: `Creator ${label}: max_fee is missing or not a number` });
        else if (std !== null && max < std) issues.push({ ...at, field: "max_fee", message: `Creator ${label}: max_fee (${max}) is below standard_fee (${std})` });
        if (id && !creatorById.has(id)) {
          const c: Creator = { creator_id: id, name: name || id, email: email.toLowerCase(), niche, standard_fee: std ?? 0, max_fee: max ?? 0 };
          creatorById.set(id, c);
          creators.push(c);
        }
      }
    }
  }

  if (iws) {
    const s = readSheet(iws);
    const missing = INVITE_COLS.filter((c) => !s.headers.has(c));
    if (missing.length) issues.push({ sheet: "Invitations", message: `Invitations sheet is missing column(s): ${missing.join(", ")}` });
    else {
      if (!s.rows.length) issues.push({ sheet: "Invitations", message: "Invitations sheet has no invitations" });
      const seen = new Set<string>();
      for (const r of s.rows) {
        const id = cellText(r.get("invite_id"));
        const label = id || `Invitations row ${r.rowNumber}`;
        const cid = cellText(r.get("creator_id"));
        const campaign = cellText(r.get("campaign"));
        const deliverables = cellText(r.get("deliverables"));
        const dl = deadlineText(r.get("post_deadline"));
        const mgr = cellText(r.get("manager_email")).replace(/^mailto:/i, "");
        const at = { sheet: "Invitations", row: r.rowNumber };
        if (!id) issues.push({ ...at, field: "invite_id", message: `Invitations row ${r.rowNumber}: missing invite_id` });
        else if (seen.has(id)) issues.push({ ...at, field: "invite_id", message: `Invite ${id} appears more than once` });
        if (!cid) issues.push({ ...at, field: "creator_id", message: `${label}: missing creator_id` });
        else if (cws && !creatorById.has(cid)) issues.push({ ...at, field: "creator_id", message: `${label}: creator ${cid} is not on the Creators sheet` });
        if (!campaign) issues.push({ ...at, field: "campaign", message: `${label}: missing campaign` });
        if (!deliverables) issues.push({ ...at, field: "deliverables", message: `${label}: missing deliverables` });
        if (!dl.text) issues.push({ ...at, field: "post_deadline", message: `${label}: missing post_deadline` });
        else if (!dl.valid) issues.push({ ...at, field: "post_deadline", message: `${label}: post_deadline "${dl.text}" is not a date` });
        if (!mgr) issues.push({ ...at, field: "manager_email", message: `${label}: no manager email` });
        else if (!EMAIL_RE.test(mgr)) issues.push({ ...at, field: "manager_email", message: `${label}: invalid manager email "${mgr}"` });
        else managerEmails.add(mgr.toLowerCase());
        if (id && !seen.has(id)) {
          seen.add(id);
          invitations.push({ invite_id: id, creator_id: cid, campaign, deliverables, post_deadline: dl.text, manager_email: mgr.toLowerCase() });
        }
      }
    }
  }

  if (issues.length) return { ok: false, issues, managerEmails: [...managerEmails] };
  return { ok: true, creators, invitations, managerEmails: [...managerEmails] };
}

export async function parseRoster(buf: ArrayBuffer | Buffer): Promise<RosterResult> {
  if (!buf || (buf as ArrayBuffer).byteLength === 0) {
    return { ok: false, issues: [{ message: "No file received. Upload the roster as an .xlsx file." }], managerEmails: [] };
  }
  return validateWorkbook(await loadWorkbook(buf));
}
