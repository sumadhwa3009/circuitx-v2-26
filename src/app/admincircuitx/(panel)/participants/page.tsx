import Link from "next/link";
import { Download, Upload } from "lucide-react";
import { createClient } from "@/lib/supabase/server";
import { THEMES } from "@/lib/participants/import";

type Team = {
  id: string; regn_id: string; name: string; theme: "CX01" | "CX02"; status: "shortlisted" | "waitlisted" | "confirmed" | "withdrawn";
  fee_status: "pending" | "paid" | "waived"; is_test: boolean; participants: { count: number }[];
};

const STATUSES = ["shortlisted", "waitlisted", "confirmed", "withdrawn"] as const;

function link(p: { theme?: string; status?: string; q?: string }) {
  const qs = new URLSearchParams();
  if (p.theme) qs.set("theme", p.theme);
  if (p.status) qs.set("status", p.status);
  if (p.q) qs.set("q", p.q);
  const s = qs.toString();
  return `/admincircuitx/participants${s ? `?${s}` : ""}`;
}

export default async function Teams({ searchParams }: { searchParams: Promise<{ theme?: string; status?: string; q?: string; deleted?: string; cleared?: string }> }) {
  const sp = await searchParams;
  const theme = (THEMES as string[]).includes(sp.theme ?? "") ? sp.theme : undefined;
  const status = (STATUSES as readonly string[]).includes(sp.status ?? "") ? sp.status : undefined;
  const q = (sp.q ?? "").trim().slice(0, 80);

  const supabase = await createClient();
  const { data } = await supabase
    .from("participant_teams")
    .select("id, regn_id, name, theme, status, fee_status, is_test, participants(count)")
    .order("theme").order("name");
  const all = (data ?? []) as unknown as Team[];
  const size = (t: Team) => t.participants?.[0]?.count ?? 0;

  const list = all.filter((t) =>
    (!theme || t.theme === theme) && (!status || t.status === status) &&
    (!q || t.name.toLowerCase().includes(q.toLowerCase()) || t.regn_id.toLowerCase().includes(q.toLowerCase())));

  const stat = all.filter((t) => !t.is_test); // test teams are not counted
  const people = stat.reduce((n, t) => n + size(t), 0);
  // teams in play for a theme: shortlisted or confirmed (waitlisted and withdrawn are counted separately, nothing is capped)
  const count = (th: string) => stat.filter((t) => t.theme === th && (t.status === "shortlisted" || t.status === "confirmed")).length;

  return (
    <>
      {sp.deleted && <p className="aalert ok" role="status">The team was deleted.</p>}
      {sp.cleared && <p className="aalert ok" role="status">All teams and participants were deleted. You can import the real file now.</p>}
      <div className="astats mb">
        <div className="astat"><span>Teams</span><b>{stat.length}</b></div>
        <div className="astat"><span>People</span><b>{people}</b></div>
        <div className="astat"><span>CX01 shortlisted</span><b>{count("CX01")}</b></div>
        <div className="astat"><span>CX02 shortlisted</span><b>{count("CX02")}</b></div>
        <div className="astat"><span>Waitlisted</span><b>{stat.filter((t) => t.status === "waitlisted").length}</b></div>
        <div className="astat good"><span>Fee paid</span><b>{stat.filter((t) => t.fee_status === "paid").length}</b></div>
      </div>

      <div className="pt-bar">
        <form className="pt-search" action="/admincircuitx/participants">
          {theme && <input type="hidden" name="theme" value={theme} />}
          {status && <input type="hidden" name="status" value={status} />}
          <label className="sr" htmlFor="pt-q">Search teams</label>
          <input id="pt-q" className="ainput" name="q" defaultValue={q} placeholder="Search by team name or Regn ID" maxLength={80} />
          <button className="ab ab-ghost" type="submit">Search</button>
        </form>
        <div className="pt-actions">
          <Link href="/admincircuitx/participants/import" className="ab ab-pri"><Upload size={16} aria-hidden="true" />Import CSV</Link>
          <a href="/admincircuitx/participants/export" download className="ab ab-ghost"><Download size={16} aria-hidden="true" />Export</a>
        </div>
      </div>

      <div className="pt-chips" aria-label="Filter teams">
        <Link href={link({ status, q })} className={!theme ? "on" : ""}>All themes</Link>
        {THEMES.map((t) => <Link key={t} href={link({ theme: t, status, q })} className={theme === t ? "on" : ""}>{t}</Link>)}
        <span className="pt-sep" aria-hidden="true" />
        <Link href={link({ theme, q })} className={!status ? "on" : ""}>Any status</Link>
        {STATUSES.map((s) => <Link key={s} href={link({ theme, status: s, q })} className={status === s ? "on" : ""}>{s}</Link>)}
      </div>

      {all.length === 0 ? (
        <div className="acard pt-empty"><p>No teams yet.</p><Link href="/admincircuitx/participants/import" className="ab ab-pri">Import the shortlist</Link></div>
      ) : list.length === 0 ? (
        <div className="acard pt-empty"><p>No teams match these filters.</p></div>
      ) : (
        <ul className="pt-list">
          {list.map((t) => (
            <li key={t.id}>
              <Link href={`/admincircuitx/participants/${t.id}`} className={`pt-team ${t.status === "withdrawn" ? "off" : ""}`}>
                <span className="pt-main"><b>{t.name}{t.is_test && <em className="pt-testtag">TEST</em>}</b><small>Regn ID {t.regn_id}</small></span>
                <span className="pt-tags">
                  <span className={`pt-tag th-${t.theme}`}>{t.theme}</span>
                  <span className={`apill ${t.status === "confirmed" ? "approved" : t.status === "withdrawn" ? "rejected" : t.status === "waitlisted" ? "wait" : ""}`}>{t.status}</span>
                  <span className={`apill ${t.fee_status === "pending" ? "" : "approved"}`}>Fee {t.fee_status}</span>
                </span>
                <span className="pt-size">{size(t)} {size(t) === 1 ? "member" : "members"}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
