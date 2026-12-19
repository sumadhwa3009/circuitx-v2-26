import { createClient } from "@/lib/supabase/server";
import { ActionForm, SubmitButton } from "@/components/ui/ActionForm";
import { assignXfactor, saveXfactorSettings } from "./actions";

type Team = { id: string; name: string; theme: "CX01" | "CX02"; status: string };
type Xf = { id: string; theme: string; label: string; title: string };

export default async function XFactor({ searchParams }: { searchParams: Promise<{ error?: string; saved?: string }> }) {
  const sp = await searchParams;
  const supabase = await createClient();
  const [{ data: teams }, { data: xfs }, { data: links }, { data: set }] = await Promise.all([
    supabase.from("participant_teams").select("id, name, theme, status").eq("is_test", false).neq("status", "withdrawn").order("theme").order("name"),
    supabase.from("xfactors").select("id, theme, label, title").order("label"),
    supabase.from("team_xfactors").select("team_id, xfactor_id"),
    supabase.from("xfactor_settings").select("revealed, auto_at_surprise").eq("key", "xfactor").maybeSingle(),
  ]);
  const list = (teams ?? []) as Team[], all = (xfs ?? []) as Xf[];
  const by = new Map((links ?? []).map((l) => [l.team_id, l.xfactor_id]));
  const taken = new Map<string, number>(); by.forEach((x) => taken.set(x, (taken.get(x) ?? 0) + 1));
  const missing = list.filter((t) => !by.has(t.id) && t.status !== "waitlisted").length;

  return (
    <>
      {sp.saved && <p className="aalert ok" role="status">Saved.</p>}
      {sp.error && <p className="aalert" role="alert">Something went wrong. Run the xfactors migration first, then try again.</p>}
      {!set ? <p className="aalert" role="alert">X-Factor tables are missing. Run the xfactors migration.</p> : (
        <section className="acard pt-settings">
          <h2>Reveal</h2>
          <p className="amuted">Teams see nothing about X-Factors until it is revealed. Then the challenge appears on each confirmed team&apos;s portal page by itself, within about 30 seconds.</p>
          <ActionForm action={saveXfactorSettings} className="pt-form">
            <label className="acheck-pt"><input type="checkbox" name="revealed" defaultChecked={set.revealed} /><span><b>Reveal now to every team</b><small>Tick and save to reveal immediately. Untick and save to hide it again.</small></span></label>
            <label className="acheck-pt"><input type="checkbox" name="auto" defaultChecked={set.auto_at_surprise} /><span><b>Reveal automatically at the surprise time</b><small>Uses the surprise time set in Build timer (midnight by default).</small></span></label>
            <div><SubmitButton className="ab ab-pri" type="submit">Save</SubmitButton></div>
          </ActionForm>
        </section>
      )}
      <div className="astats mb">
        <div className="astat"><span>Teams</span><b>{list.length}</b></div>
        <div className={`astat ${missing ? "warn" : "good"}`}><span>Without a challenge</span><b>{missing}</b></div>
        <div className="astat"><span>Challenges</span><b>{all.length}</b></div>
      </div>
      <ul className="pt-list">
        {list.map((t) => {
          const cur = by.get(t.id) ?? "";
          const dupe = cur && (taken.get(cur) ?? 0) > 1;
          return (
            <li key={t.id} className="acard">
              <ActionForm action={assignXfactor} className="pt-search wide">
                <input type="hidden" name="team" value={t.id} />
                <span style={{ flex: "0 0 200px", minWidth: 0 }}><b>{t.name}</b> <span className={`pt-tag th-${t.theme}`}>{t.theme}</span>{t.status === "waitlisted" && <span className="apill wait">Waitlist</span>}</span>
                <select className="ainput" name="xfactor" defaultValue={cur} aria-label={`Challenge for ${t.name}`}>
                  <option value="">No challenge</option>
                  {all.filter((x) => x.theme === t.theme).map((x) => <option key={x.id} value={x.id}>{x.label}: {x.title}</option>)}
                </select>
                <SubmitButton className="ab ab-ghost ab-sm" type="submit">Save</SubmitButton>
                {dupe && <span className="apill">Shared with another team</span>}
              </ActionForm>
            </li>
          );
        })}
      </ul>
    </>
  );
}
