import Link from "next/link";
import { notFound } from "next/navigation";
import { ExternalLink, Mail, Phone } from "lucide-react";
import { createClient } from "@/lib/supabase/server";
import { THEMES, THEME_NAMES } from "@/lib/participants/import";
import { ActionForm, SubmitButton } from "@/components/ui/ActionForm";
import { deleteTeam, updateParticipantEmail, updateTeam } from "../actions";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ERRORS: Record<string, string> = {
  status: "Choose a valid status.", theme: "Choose a valid theme.", fee: "Choose a valid fee status.",
  notes: "Keep the notes under 1000 characters.", email: "Enter a valid email address.",
  emailtaken: "That email already belongs to another participant.", failed: "Could not save. Please try again.",
};

type Member = { id: string; full_name: string; email: string; phone: string; college: string | null; usn: string | null; is_leader: boolean };

export default async function TeamDetail({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ error?: string; saved?: string }> }) {
  const { id } = await params;
  const { error, saved } = await searchParams;
  if (!UUID.test(id)) notFound();

  const supabase = await createClient();
  const { data: team } = await supabase.from("participant_teams").select("*").eq("id", id).maybeSingle();
  if (!team) notFound();
  const { data } = await supabase.from("participants").select("id, full_name, email, phone, college, usn, is_leader").eq("team_id", id).order("is_leader", { ascending: false }).order("full_name");
  const { data: noteRow } = await supabase.from("participant_team_notes").select("notes").eq("team_id", id).maybeSingle();
  const members = (data ?? []) as Member[];

  return (
    <>
      <p className="amuted pt-crumb"><Link href="/admincircuitx/participants" className="link">Teams</Link> / {team.name}</p>
      <div className="adm-ph">
        <div>
          <h2 className="pt-h2">{team.name}</h2>
          <p className="amuted">Regn ID {team.regn_id} · {team.theme} · {THEME_NAMES[team.theme as "CX01" | "CX02"]}</p>
        </div>
        {team.ppt_url && <a href={team.ppt_url} target="_blank" rel="noopener noreferrer" className="ab ab-ghost"><ExternalLink size={16} aria-hidden="true" />Open the PPT</a>}
      </div>
      {team.is_test && <p className="aalert ok" role="status">This is a test team. It is hidden from the public shortlist and not counted. Delete it below when you finish testing.</p>}
      {saved && <p className="aalert ok" role="status">Saved.</p>}
      {error && ERRORS[error] && <p className="aalert" role="alert">{ERRORS[error]}</p>}

      <div className="pt-cols">
        <section className="acard">
          <h2>Members ({members.length})</h2>
          <ul className="pt-members">
            {members.map((m) => (
              <li key={m.id}>
                <div className="pt-mhead"><b>{m.full_name}</b>{m.is_leader && <span className="apill approved">Leader</span>}</div>
                <ul className="pt-contact">
                  <li><Mail size={14} aria-hidden="true" /><a href={`mailto:${m.email}`}>{m.email}</a></li>
                  <li><Phone size={14} aria-hidden="true" /><a href={`tel:${m.phone}`}>{m.phone}</a></li>
                </ul>
                {m.usn && <small className="amuted">USN / Student ID: {m.usn}</small>}
                {m.college && <small className="amuted">{m.college}</small>}
                <details className="pt-danger">
                  <summary>Change sign-in email</summary>
                  <ActionForm action={updateParticipantEmail}>
                    <input type="hidden" name="id" value={m.id} /><input type="hidden" name="team" value={team.id} />
                    <span className="amuted">Use this when the person registered with one email but signs in with another. They link again the next time they sign in.</span>
                    <label className="sr" htmlFor={`em-${m.id}`}>New email for {m.full_name}</label>
                    <input id={`em-${m.id}`} className="ainput" type="email" name="email" defaultValue={m.email} required maxLength={200} />
                    <SubmitButton className="ab ab-ghost ab-sm" type="submit">Save email</SubmitButton>
                  </ActionForm>
                </details>
              </li>
            ))}
          </ul>
        </section>

        <section className="acard">
          <h2>Manage this team</h2>
          <ActionForm action={updateTeam} className="pt-form">
            <input type="hidden" name="id" value={team.id} />
            <label className="pt-field">Status
              <select className="ainput" name="status" defaultValue={team.status}>
                <option value="shortlisted">Shortlisted</option><option value="waitlisted">Waitlisted</option><option value="confirmed">Confirmed</option><option value="withdrawn">Withdrawn</option>
              </select>
            </label>
            <label className="pt-field">Theme
              <select className="ainput" name="theme" defaultValue={team.theme}>
                {THEMES.map((t) => <option key={t} value={t}>{t} · {THEME_NAMES[t]}</option>)}
              </select>
            </label>
            <label className="pt-field">Round 2 fee
              <select className="ainput" name="fee_status" defaultValue={team.fee_status}>
                <option value="pending">Pending</option><option value="paid">Paid</option><option value="waived">Waived</option>
              </select>
            </label>
            <label className="pt-field">Notes <small>Only admins see this</small>
              <textarea className="ainput" name="notes" rows={4} maxLength={1000} defaultValue={noteRow?.notes ?? ""} />
            </label>
            <div><SubmitButton className="ab ab-pri" type="submit">Save changes</SubmitButton></div>
          </ActionForm>
          <p className="amuted">Re-importing a corrected CSV updates names, themes, contacts and the PPT link, but not mobile numbers or institution that participants corrected themselves. It never changes status, fee or notes. To move a team up from the waitlist, change its status to Shortlisted.</p>
          <details className="pt-danger">
            <summary>Delete this team</summary>
            <ActionForm action={deleteTeam}>
              <input type="hidden" name="id" value={team.id} />
              <span className="amuted">This permanently removes the team and its {members.length} {members.length === 1 ? "member" : "members"}. If the team simply dropped out, set the status to Withdrawn instead and keep the record.</span>
              <SubmitButton className="ab ab-danger ab-sm" type="submit">Yes, delete this team</SubmitButton>
            </ActionForm>
          </details>
        </section>
      </div>
    </>
  );
}
