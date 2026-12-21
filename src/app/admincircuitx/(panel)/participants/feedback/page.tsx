import { Download } from "lucide-react";
import { createClient } from "@/lib/supabase/server";
import { ActionForm, SubmitButton } from "@/components/ui/ActionForm";
import { setFeedbackOpen } from "./actions";

type Resp = {
  participant_id: string; r_overall: number; r_organisation: number; r_venue: number; r_food: number; r_freedom: number; r_support: number;
  would_return: string; liked: string | null; improve: string | null; comments: string | null; submitted_at: string;
  participants: { full_name: string; participant_teams: { name: string; theme: string } | null } | null;
};
type Person = { id: string; full_name: string; phone: string; participant_teams: { name: string; status: string; fee_status: string; is_test: boolean } | null };

const KEYS = [["r_overall", "Overall"], ["r_organisation", "Organisation"], ["r_venue", "Venue"], ["r_food", "Food"], ["r_freedom", "Own problem"], ["r_support", "Support"]] as const;
const when = (iso: string) => new Date(iso).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", hour: "numeric", minute: "2-digit", hour12: true });

export default async function Feedback({ searchParams }: { searchParams: Promise<{ error?: string; saved?: string }> }) {
  const sp = await searchParams;
  const supabase = await createClient();
  const [{ data: set }, { data: rows }, { data: people }] = await Promise.all([
    supabase.from("feedback_settings").select("is_open").eq("key", "feedback").maybeSingle(),
    supabase.from("feedback_responses").select("*, participants(full_name, participant_teams(name, theme))").order("submitted_at", { ascending: false }),
    supabase.from("participants").select("id, full_name, phone, participant_teams(name, status, fee_status, is_test)").order("full_name"),
  ]);
  const resp = (rows ?? []) as unknown as Resp[];
  const done = new Set(resp.map((r) => r.participant_id));
  const expected = ((people ?? []) as unknown as Person[]).filter((p) => {
    const t = p.participant_teams;
    return t && !t.is_test && t.status !== "withdrawn" && (t.status === "confirmed" || t.fee_status === "paid" || t.fee_status === "waived");
  });
  const pending = expected.filter((p) => !done.has(p.id));
  const avg = (k: (typeof KEYS)[number][0]) => (resp.length ? (resp.reduce((n, r) => n + r[k], 0) / resp.length).toFixed(1) : "-");
  const again = (v: string) => resp.filter((r) => r.would_return === v).length;

  return (
    <>
      {sp.saved && <p className="aalert ok" role="status">Saved.</p>}
      {sp.error && <p className="aalert" role="alert">Something went wrong. Run the feedback migration first, then try again.</p>}
      {!set ? <p className="aalert" role="alert">Feedback tables are missing. Run the feedback migration.</p> : (
        <section className="acard pt-settings">
          <div className="pt-pub-top">
            <div>
              <span className={`apill ${set.is_open ? "approved" : "rejected"}`}>{set.is_open ? "Open" : "Closed"}</span>
              <h2>Feedback form</h2>
              <p className="amuted">{set.is_open ? "Confirmed participants see the form at the top of their portal page until they submit." : "Open it when you want participants to be asked for feedback."}</p>
            </div>
            <div className="pt-actions">
              <a href="/admincircuitx/participants/feedback/export" download className="ab ab-ghost"><Download size={16} aria-hidden="true" />Export CSV</a>
              <ActionForm action={setFeedbackOpen}><input type="hidden" name="open" value={String(!set.is_open)} /><SubmitButton className={`ab ${set.is_open ? "ab-ghost" : "ab-pri"}`} type="submit">{set.is_open ? "Close the form" : "Open the form"}</SubmitButton></ActionForm>
            </div>
          </div>
        </section>
      )}

      <div className="astats mb">
        <div className="astat good"><span>Responses</span><b>{resp.length}/{expected.length}</b></div>
        {KEYS.map(([k, l]) => <div className="astat" key={k}><span>{l} (avg of 5)</span><b>{avg(k)}</b></div>)}
        <div className="astat"><span>Attend again</span><b>{again("yes")}Y {again("maybe")}M {again("no")}N</b></div>
      </div>

      {resp.length === 0 ? <div className="acard pt-empty"><p>No responses yet.</p></div> : (
        <div className="pt-table-wrap">
          <table className="pt-table">
            <thead><tr><th>Name</th><th>Team</th>{KEYS.map(([, l]) => <th key={l}>{l}</th>)}<th>Again</th><th>Liked</th><th>Improve</th><th>Other</th><th>When</th></tr></thead>
            <tbody>
              {resp.map((r) => (
                <tr key={r.participant_id}>
                  <td><b>{r.participants?.full_name}</b></td><td>{r.participants?.participant_teams?.name}</td>
                  {KEYS.map(([k]) => <td key={k}>{r[k]}</td>)}
                  <td>{r.would_return}</td><td>{r.liked ?? "-"}</td><td>{r.improve ?? "-"}</td><td>{r.comments ?? "-"}</td><td>{when(r.submitted_at)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {pending.length > 0 && (
        <details className="acard pt-unpaid">
          <summary>Not submitted yet ({pending.length})</summary>
          <ul>{pending.map((p) => <li key={p.id}><b>{p.full_name}</b> <small>{p.participant_teams?.name}</small> <a href={`tel:${p.phone}`}>{p.phone}</a></li>)}</ul>
        </details>
      )}
    </>
  );
}
