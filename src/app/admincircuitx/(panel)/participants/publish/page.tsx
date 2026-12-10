import Link from "next/link";
import { ExternalLink } from "lucide-react";
import { createClient } from "@/lib/supabase/server";
import { THEMES, THEME_NAMES } from "@/lib/participants/import";
import { ActionForm, SubmitButton } from "@/components/ui/ActionForm";
import { saveShortlistSettings, saveWaitlistOrder, setShortlistPublished } from "../actions";

const ERRORS: Record<string, string> = {
  missing: "The shortlist settings are missing in the database. Run the shortlist_publish migration first.",
  empty: "There are no shortlisted teams yet, so there is nothing to publish.",
  message: "Keep the note under 300 characters.",
  rank: "Waitlist positions must be whole numbers from 1 to 99.",
  failed: "Something went wrong. Please try again.",
};

type Team = { id: string; name: string; theme: "CX01" | "CX02"; status: string; waitlist_rank: number | null };

export default async function Publish({ searchParams }: { searchParams: Promise<{ error?: string; saved?: string }> }) {
  const { error, saved } = await searchParams;
  const supabase = await createClient();
  const [{ data: s }, { data: rows }] = await Promise.all([
    supabase.from("shortlist_settings").select("*").eq("key", "shortlist").maybeSingle(),
    supabase.from("participant_teams").select("id, name, theme, status, waitlist_rank, is_test").order("theme").order("name"),
  ]);
  const teams = ((rows ?? []) as (Team & { is_test: boolean })[]).filter((t) => !t.is_test);
  const live = (th: string) => teams.filter((t) => t.theme === th && (t.status === "shortlisted" || t.status === "confirmed")).length;
  const waiting = teams.filter((t) => t.status === "waitlisted");

  return (
    <>
      {saved && <p className="aalert ok" role="status">Saved. The public page has been updated.</p>}
      {error && ERRORS[error] && <p className="aalert" role="alert">{ERRORS[error]}</p>}

      {!s ? (
        <p className="aalert" role="alert">{ERRORS.missing}</p>
      ) : (
        <div className="pt-pub">
          <section className="acard">
            <div className="pt-pub-top">
              <div>
                <span className={`apill ${s.is_published ? "approved" : ""}`}>{s.is_published ? "Published" : "Not published"}</span>
                <h2>Public shortlist page</h2>
                <p className="amuted">
                  {s.is_published
                    ? "Visitors can see the shortlisted teams at /shortlist."
                    : "Visitors currently see a \"to be announced\" message at /shortlist. Publish it when the shortlist is ready to announce."}
                </p>
              </div>
              <div className="pt-actions">
                <Link href="/shortlist" target="_blank" className="ab ab-ghost"><ExternalLink size={16} aria-hidden="true" />Open the page</Link>
                <ActionForm action={setShortlistPublished}>
                  <input type="hidden" name="publish" value={String(!s.is_published)} />
                  <SubmitButton className={`ab ${s.is_published ? "ab-ghost" : "ab-pri"}`} type="submit">{s.is_published ? "Unpublish" : "Publish the shortlist"}</SubmitButton>
                </ActionForm>
              </div>
            </div>
          </section>

          <section className="acard">
            <h2>What visitors will see</h2>
            <ul className="pt-pub-list">
              {THEMES.map((th) => <li key={th}><b>{live(th)}</b> teams in {th} · {THEME_NAMES[th]}</li>)}
              <li><b>{waiting.length}</b> waitlisted {waiting.length === 1 ? "team" : "teams"} {s.show_waitlist ? "(shown)" : "(hidden)"}</li>
            </ul>
            <p className="amuted">Only the team name, team leader's name, theme and status (Shortlisted or Waitlisted) are public. Emails, phone numbers, colleges and other members are never shown. Withdrawn teams are never shown. Teams appear in alphabetical order.</p>
          </section>

          <section className="acard">
            <h2>Page settings</h2>
            <ActionForm action={saveShortlistSettings} className="pt-form">
              <label className="acheck-pt"><input type="checkbox" name="show_waitlist" defaultChecked={s.show_waitlist} /><span><b>Show the waitlist</b><small>Waitlisted teams appear in their own section, in the order set below.</small></span></label>
              <label className="pt-field">Note above the list <small>Optional, up to 300 characters</small>
                <textarea className="ainput" name="message" rows={3} maxLength={300} defaultValue={s.message ?? ""} placeholder="Congratulations to all shortlisted teams!" />
              </label>
              <div><SubmitButton className="ab ab-pri" type="submit">Save settings</SubmitButton></div>
            </ActionForm>
          </section>

          <section className="acard">
            <h2>Waitlist order</h2>
            {waiting.length === 0 ? (
              <p className="amuted">No waitlisted teams. Set a team&apos;s status to Waitlisted on its page, or import a file with Status = Waitlisted.</p>
            ) : (
              <ActionForm action={saveWaitlistOrder} className="pt-form">
                <p className="amuted">Position 1 is the first team to be promoted. Number each theme separately. Leave a box empty to show no number.</p>
                {THEMES.map((th) => {
                  const list = waiting.filter((t) => t.theme === th).sort((a, b) => (a.waitlist_rank ?? 99) - (b.waitlist_rank ?? 99) || a.name.localeCompare(b.name));
                  if (!list.length) return null;
                  return (
                    <fieldset key={th} className="pt-rank-group">
                      <legend>{th} · {THEME_NAMES[th]}</legend>
                      {list.map((t) => (
                        <label key={t.id} className="pt-rank">
                          <input className="ainput" type="number" name={`rank_${t.id}`} min={1} max={99} defaultValue={t.waitlist_rank ?? ""} aria-label={`Waitlist position of ${t.name}`} />
                          <span>{t.name}</span>
                        </label>
                      ))}
                    </fieldset>
                  );
                })}
                <div><SubmitButton className="ab ab-pri" type="submit">Save order</SubmitButton></div>
              </ActionForm>
            )}
          </section>
        </div>
      )}
    </>
  );
}
