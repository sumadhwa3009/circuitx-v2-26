import { NextResponse } from "next/server";
import { can, getSession } from "@/lib/auth/permissions";
import { createClient } from "@/lib/supabase/server";

// Stops spreadsheet formula injection from text typed into the source file.
const cell = (v: unknown) => {
  let s = v == null ? "" : String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return `"${s.replace(/"/g, '""')}"`;
};

type Row = {
  full_name: string; email: string; phone: string; usn: string | null; college: string | null; is_leader: boolean;
  participant_teams: { regn_id: string; name: string; theme: string; status: string; fee_status: string; ppt_url: string | null } | null;
};

export async function GET() {
  const { admin } = await getSession();
  if (!admin || !can(admin, "participants.manage")) return new NextResponse("Forbidden", { status: 403 });

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("participants")
    .select("full_name, email, phone, usn, college, is_leader, participant_teams(regn_id, name, theme, status, fee_status, ppt_url)")
    .order("full_name");
  if (error) return new NextResponse("Export failed", { status: 500 });

  const head = ["Regn ID", "Team", "Theme", "Team status", "Fee status", "Name", "Role", "Email", "Phone", "USN / Student ID", "College", "PPT"];
  const lines = [head.map(cell).join(",")];
  const rows = ((data ?? []) as unknown as Row[]).sort((a, b) =>
    (a.participant_teams?.name ?? "").localeCompare(b.participant_teams?.name ?? "") || Number(b.is_leader) - Number(a.is_leader));
  for (const r of rows) {
    const t = r.participant_teams;
    lines.push([t?.regn_id, t?.name, t?.theme, t?.status, t?.fee_status, r.full_name, r.is_leader ? "Leader" : "Member", r.email, r.phone, r.usn, r.college, t?.ppt_url].map(cell).join(","));
  }
  return new NextResponse("\uFEFF" + lines.join("\r\n"), {
    headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": 'attachment; filename="circuitx-participants.csv"', "Cache-Control": "no-store" },
  });
}
