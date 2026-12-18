// Run once from the repo root: node wire.mjs
import { readFileSync, writeFileSync } from "node:fs";
function edit(file, from, to) {
  const s = readFileSync(file, "utf8");
  if (s.includes(to)) return console.log("already done:", file);
  if (!s.includes(from)) return console.error("NOT FOUND, edit by hand:", file, "->", from);
  writeFileSync(file, s.replace(from, () => to)); console.log("edited:", file);
}
const panel = "src/app/admincircuitx/(panel)/layout.tsx", portal = "src/app/(site)/portal/page.tsx";
edit("src/lib/modules.ts", "] as const;", '  { key: "checkin.manage", label: "Check-in", desc: "Scan participant passes at entry and food counters" },\n] as const;');
edit("src/lib/auth/permissions.ts", '| "admins.manage"', '| "admins.manage" | "checkin.manage"');
edit("src/components/admin/AdminShell.tsx", "participants: UsersRound }", "participants: UsersRound, checkin: ScanLine }");
edit("src/components/admin/AdminShell.tsx", "UsersRound } from", "UsersRound, ScanLine } from");
edit(panel, "  // The admin's own", '  if (can(admin, "checkin.manage")) nav.push({ href: "/admincircuitx/checkin", label: "Check-in", icon: "checkin" });\n\n  // The admin\'s own');
edit(portal, 'import { FeeForm } from "./FeeForm";', 'import { FeeForm } from "./FeeForm";\nimport { PassCards } from "./PassCards";');
edit(portal, "usn: string | null; is_leader: boolean };", "usn: string | null; is_leader: boolean; pass_code: string };");
edit(portal, "college, usn, is_leader\")", "college, usn, is_leader, pass_code\")");
edit(portal, '      <section className="pr-card" id="fee">', '      {team.status !== "withdrawn" && (team.status === "confirmed" || team.fee_status === "paid" || team.fee_status === "waived") && <PassCards team={team.name} members={members} />}\n\n      <section className="pr-card" id="fee">');
