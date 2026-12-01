import { writeFileSync, mkdirSync } from "node:fs";
import { makeRoster } from "../src/lib/testkit";
import { CREATOR_COLS, INVITE_COLS } from "../src/lib/roster";

// Sample files served from /samples. Addresses use example.com, so nothing is really emailed.
const names = ["Riya Kapoor", "Aarav Mehta", "Sana Shaikh", "Kabir Rao", "Meera Iyer", "Dev Malhotra", "Ananya Sen", "Ishaan Gupta", "Tara Nair", "Vihaan Joshi"];
const niches = ["Skincare", "Beauty", "Lifestyle", "Skincare", "Wellness", "Grooming", "Beauty", "Lifestyle", "Skincare", "Fitness"];

async function main() {
  mkdirSync("public/samples", { recursive: true });
  const creators = names.map((n, i) => [`C${String(i + 1).padStart(3, "0")}`, n, `${n.split(" ")[0].toLowerCase()}@example.com`, niches[i], 10000 + i * 1000, 14000 + i * 1000]);
  const invites = names.map((_, i) => [`INV-${String(i + 1).padStart(3, "0")}`, `C${String(i + 1).padStart(3, "0")}`, "Glow Serum Launch", "1 Reel and 2 Stories", "2026-12-15", "manager@example.com"]);
  writeFileSync("public/samples/glowleaf_template.xlsx", await makeRoster([["C001", "Riya Kapoor", "riya.kapoor@example.com", "Skincare", 10000, 14000]], [["INV-001", "C001", "Glow Serum Launch", "1 Reel and 2 Stories", "2026-12-15", "manager@example.com"]]));
  writeFileSync("public/samples/sample_campaign.xlsx", await makeRoster(creators, invites));
  writeFileSync("public/samples/bad_roster.xlsx", await makeRoster(
    [["C001", "Riya Kapoor", "", "Skincare", 10000, 14000], ["C002", "Aarav Mehta", "aarav@example.com", "Beauty", "twelve", 15000]],
    [["INV-001", "C001", "Glow Serum Launch", "1 Reel", "2026-12-15", "manager@example.com"], ["INV-002", "C009", "Glow Serum Launch", "1 Reel", "2026-12-15", "manager@example.com"], ["INV-003", "C002", "Glow Serum Launch", "1 Reel", "2026-12-15", ""]],
  ));
  writeFileSync("public/samples/missing_sheet.xlsx", await makeRoster([["C001", "Riya Kapoor", "riya@example.com", "Skincare", 10000, 14000]], null));
  console.log("wrote public/samples", CREATOR_COLS.length, INVITE_COLS.length);
}
main();
