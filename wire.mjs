// Run once from the repo root: node wire.mjs
import { readFileSync, writeFileSync } from "node:fs";
function edit(file, from, to) {
  const s = readFileSync(file, "utf8");
  if (s.includes(to)) return console.log("already done:", file);
  if (!s.includes(from)) return console.error("NOT FOUND, edit by hand:", file, "->", from);
  writeFileSync(file, s.replace(from, () => to)); console.log("edited:", file);
}
const panel = "src/app/admincircuitx/(panel)/layout.tsx";
edit("src/lib/modules.ts", "] as const;", '  { key: "checkin.manage", label: "Check-in", desc: "Scan participant passes at entry and food counters" },\n] as const;');
edit("src/lib/auth/permissions.ts", '| "admins.manage"', '| "admins.manage" | "checkin.manage"');
edit("src/components/admin/AdminShell.tsx", "participants: UsersRound }", "participants: UsersRound, checkin: ScanLine }");
edit("src/components/admin/AdminShell.tsx", "UsersRound } from", "UsersRound, ScanLine } from");
edit(panel, "  // The admin's own", '  if (can(admin, "checkin.manage")) nav.push({ href: "/admincircuitx/checkin", label: "Check-in", icon: "checkin" });\n\n  // The admin\'s own');
