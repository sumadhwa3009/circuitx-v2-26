// Run once from the repo root: node wire-xfactor.mjs   (adds the X-Factor tab to Participants)
import { readFileSync, writeFileSync } from "node:fs";
const f = "src/components/admin/ParticipantTabs.tsx";
let s = readFileSync(f, "utf8");
if (s.includes("xfactor")) { console.log("already done"); process.exit(0); }
const a = '["people", "publish", "payments", "import"]';
const b = '  { href: `${BASE}/import`, label: "Import", on: (p: string) => p.startsWith(`${BASE}/import`) },';
if (!s.includes(a) || !s.includes(b)) { console.error("Not found: add 'xfactor' to the OTHERS list and a tab { href: `${BASE}/xfactor`, label: \"X-Factor\", on: (p) => p.startsWith(`${BASE}/xfactor`) } by hand"); process.exit(1); }
s = s.replace(a, '["people", "publish", "payments", "import", "xfactor"]');
s = s.replace(b, b + '\n  { href: `${BASE}/xfactor`, label: "X-Factor", on: (p: string) => p.startsWith(`${BASE}/xfactor`) },');
writeFileSync(f, s); console.log("edited:", f);
