import ExcelJS from "exceljs";
import { CREATOR_COLS, INVITE_COLS } from "./roster";

type Row = (string | number | Date | null)[];

/** Builds an .xlsx roster in memory. Pass null for a sheet to leave it out. */
export async function makeRoster(creators: Row[] | null, invites: Row[] | null, opts: { creatorHeader?: string[]; inviteHeader?: string[]; creatorSheet?: string; inviteSheet?: string } = {}): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  if (creators) {
    const ws = wb.addWorksheet(opts.creatorSheet ?? "Creators");
    ws.addRow(opts.creatorHeader ?? [...CREATOR_COLS]);
    creators.forEach((r) => ws.addRow(r));
  }
  if (invites) {
    const ws = wb.addWorksheet(opts.inviteSheet ?? "Invitations");
    ws.addRow(opts.inviteHeader ?? [...INVITE_COLS]);
    invites.forEach((r) => ws.addRow(r));
  }
  if (!creators && !invites) wb.addWorksheet("Sheet1");
  return Buffer.from(await wb.xlsx.writeBuffer());
}

export const MGR = "manager@glowleaf.test";

/** Ten creators, all with standard 10000 / max 14000 unless changed. */
export function sampleCreators(n = 10): Row[] {
  return Array.from({ length: n }, (_, i) => {
    const id = `C${String(i + 1).padStart(3, "0")}`;
    return [id, `Creator ${i + 1}`, `c${i + 1}@creators.test`, "Skincare", 10000, 14000];
  });
}

export function sampleInvites(n = 10, deliverables = "1 Reel and 2 Stories"): Row[] {
  return Array.from({ length: n }, (_, i) => [`INV-${String(i + 1).padStart(3, "0")}`, `C${String(i + 1).padStart(3, "0")}`, "Glow Serum Launch", deliverables, "2026-12-15", MGR]);
}
