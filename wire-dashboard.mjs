// Run once from the repo root: node wire-dashboard.mjs
import { readFileSync, writeFileSync } from "node:fs";
const f = "src/app/admincircuitx/(panel)/dashboard/page.tsx";
let s = readFileSync(f, "utf8");
if (s.includes("/admincircuitx/checkin")) { console.log("already done"); process.exit(0); }
const a = "Timer, UsersRound }", b = ', show: can(admin, "participants.manage") },\n  ]';
if (!s.includes(a) || !s.includes(b)) { console.error("Not found, add by hand (see below)"); process.exit(1); }
s = s.replace(a, "Timer, UsersRound, ScanLine }");
s = s.replace(b, ', show: can(admin, "participants.manage") },\n    { href: "/admincircuitx/checkin", title: "Check-in", desc: "Scan participant passes at entry and food counters", Icon: ScanLine, show: can(admin, "checkin.manage") },\n  ]');
writeFileSync(f, s); console.log("edited:", f);
