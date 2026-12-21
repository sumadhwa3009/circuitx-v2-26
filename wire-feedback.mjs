// Run once from the repo root: node wire-feedback.mjs   (adds the Feedback tab to Participants)
import { readFileSync, writeFileSync } from "node:fs";
const f = "src/components/admin/ParticipantTabs.tsx";
let s = readFileSync(f, "utf8");
if (s.includes('"feedback"')) { console.log("already done"); process.exit(0); }
const re = /(\["people"[^\]]*)\]/, b = '  { href: `${BASE}/import`, label: "Import", on: (p: string) => p.startsWith(`${BASE}/import`) },';
if (!re.test(s) || !s.includes(b)) { console.error("Not found: add \"feedback\" to the OTHERS list and a tab { href: `${BASE}/feedback`, label: \"Feedback\", on: (p) => p.startsWith(`${BASE}/feedback`) } by hand"); process.exit(1); }
s = s.replace(re, '$1, "feedback"]').replace(b, b + '\n  { href: `${BASE}/feedback`, label: "Feedback", on: (p: string) => p.startsWith(`${BASE}/feedback`) },');
writeFileSync(f, s); console.log("edited:", f);
