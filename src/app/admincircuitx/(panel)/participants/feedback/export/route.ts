import { NextResponse } from "next/server";
import { can, getSession } from "@/lib/auth/permissions";
import { createClient } from "@/lib/supabase/server";

// Stops spreadsheet formula injection from text typed by participants.
const cell = (v: unknown) => {
  let s = v == null ? "" : String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return `"${s.replace(/"/g, '""')}"`;
};

type Row = Record<string, unknown> & { participants: { full_name: string; email: string; participant_teams: { name: string; theme: string } | null } | null };

export async function GET() {
  const { admin } = await getSession();
  if (!admin || !can(admin, "participants.manage")) return new NextResponse("Forbidden", { status: 403 });
  const supabase = await createClient();
  const { data, error } = await supabase.from("feedback_responses").select("*, participants(full_name, email, participant_teams(name, theme))").order("submitted_at");
  if (error) return new NextResponse("Export failed", { status: 500 });

  const head = ["Submitted (IST)", "Name", "Email", "Team", "Theme", "Overall", "Organisation", "Venue", "Food", "Own problem", "X-Factor", "Support", "Attend again", "Liked most", "Improve", "Other comments"];
  const lines = [head.map(cell).join(",")];
  for (const r of (data ?? []) as unknown as Row[]) {
    const p = r.participants, t = p?.participant_teams;
    lines.push([new Date(String(r.submitted_at)).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" }), p?.full_name, p?.email, t?.name, t?.theme,
      r.r_overall, r.r_organisation, r.r_venue, r.r_food, r.r_freedom, r.r_xfactor, r.r_support, r.would_return, r.liked, r.improve, r.comments].map(cell).join(","));
  }
  return new NextResponse("\uFEFF" + lines.join("\r\n"), {
    headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": 'attachment; filename="circuitx-feedback.csv"', "Cache-Control": "no-store" },
  });
}
