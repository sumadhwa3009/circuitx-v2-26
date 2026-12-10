import Link from "next/link";
import { createClient } from "@/lib/supabase/server";

type Person = {
  id: string; full_name: string; email: string; phone: string; usn: string | null; college: string | null; is_leader: boolean;
  participant_teams: { id: string; name: string; theme: string } | null;
};

export default async function People({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const { q: raw } = await searchParams;
  const q = (raw ?? "").trim().slice(0, 80).toLowerCase();

  const supabase = await createClient();
  const { data } = await supabase
    .from("participants")
    .select("id, full_name, email, phone, usn, college, is_leader, participant_teams(id, name, theme)")
    .order("full_name")
    .limit(1000);
  const all = (data ?? []) as unknown as Person[];
  const list = q
    ? all.filter((p) => [p.full_name, p.email, p.phone, p.usn ?? "", p.college ?? "", p.participant_teams?.name ?? ""].some((s) => s.toLowerCase().includes(q)))
    : all;

  return (
    <>
      <form className="pt-search wide" action="/admincircuitx/participants/people">
        <label className="sr" htmlFor="pp-q">Search people</label>
        <input id="pp-q" className="ainput" name="q" defaultValue={raw ?? ""} placeholder="Search by name, USN, email, phone, college or team" maxLength={80} />
        <button className="ab ab-ghost" type="submit">Search</button>
      </form>
      <p className="amuted pt-count">{list.length} {list.length === 1 ? "person" : "people"}{q ? " found" : ""}</p>

      {list.length === 0 ? (
        <div className="acard pt-empty"><p>{all.length === 0 ? "No participants yet. Import the shortlist first." : "Nobody matches that search."}</p></div>
      ) : (
        <div className="pt-table-wrap">
          <table className="pt-table">
            <thead><tr><th>Name</th><th>Team</th><th>Email</th><th>Phone</th><th>USN / Student ID</th><th>College</th></tr></thead>
            <tbody>
              {list.map((p) => (
                <tr key={p.id}>
                  <td><b>{p.full_name}</b>{p.is_leader && <span className="apill approved pt-lead">Leader</span>}</td>
                  <td>{p.participant_teams ? <Link className="link" href={`/admincircuitx/participants/${p.participant_teams.id}`}>{p.participant_teams.name}</Link> : "-"}{p.participant_teams && <small className="amuted"> {p.participant_teams.theme}</small>}</td>
                  <td><a href={`mailto:${p.email}`}>{p.email}</a></td>
                  <td><a href={`tel:${p.phone}`}>{p.phone}</a></td>
                  <td>{p.usn ?? "-"}</td>
                  <td>{p.college ?? "-"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
