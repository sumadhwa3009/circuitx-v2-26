import { requireAdmin } from "@/lib/auth/permissions";
import { createClient } from "@/lib/supabase/server";
import { can } from "@/lib/auth/permissions";
import { ActionForm, SubmitButton } from "@/components/ui/ActionForm";
import { saveItem } from "./actions";
import { Scanner, type Point } from "./Scanner";
import "./checkin.css";

export default async function CheckIn() {
  const admin = await requireAdmin("checkin.manage");
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("checkin_board");
  const editor = can(admin, "participants.manage");
  const { data: items } = editor ? await supabase.from("checkpoints").select("key, label, max_per_person, per_team, is_active").order("sort").order("label") : { data: [] };
  const Fields = ({ i }: { i?: { label: string; max_per_person: number; per_team: boolean; is_active: boolean } }) => (
    <>
      <input className="ainput" name="label" defaultValue={i?.label} placeholder="Item, e.g. Pizza" required minLength={2} maxLength={40} aria-label="Item name" />
      <input className="ainput" name="max" type="number" min={1} max={20} defaultValue={i?.max_per_person ?? 1} required aria-label="Limit" />
      <select className="ainput" name="mode" defaultValue={i?.per_team ? "team" : "person"} aria-label="Who the limit applies to"><option value="person">Per person</option><option value="team">Team pool</option></select>
      <label><input type="checkbox" name="active" defaultChecked={i?.is_active ?? true} />Active</label>
    </>
  );
  return (
    <>
      <div className="adm-ph"><div><h1>Check-in</h1><p className="amuted">Choose what you are handing out, then scan each person&apos;s pass.</p></div></div>
      {error ? <p className="aalert" role="alert">Could not load. Run the passes_checkin migration first.</p> : <Scanner points={(data ?? []) as Point[]} />}
    {editor && (
        <section className="acard ck-items">
          <h2>Items and limits</h2>
          <p className="amuted">The limit is how many times one person can be scanned for the item. Choose Team pool when the limit is shared by the whole team, whoever is scanned (for example 2 pizzas per team). Choose Per person when everyone gets their own (dinner, breakfast). Untick Active to hide an item without losing its history.</p>
          {(items ?? []).map((i) => (
            <ActionForm key={i.key} action={saveItem} className="ck-item">
              <input type="hidden" name="key" value={i.key} /><Fields i={i} /><SubmitButton className="ab ab-ghost ab-sm">Save</SubmitButton>
            </ActionForm>
          ))}
          <ActionForm action={saveItem} className="ck-item"><Fields /><SubmitButton className="ab ab-pri ab-sm">Add item</SubmitButton></ActionForm>
        </section>
      )}
    </>
  );
}
