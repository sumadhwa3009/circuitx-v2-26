import type { Metadata } from "next";
import Link from "next/link";
import { createClient } from "@supabase/supabase-js";
import { PageBanner } from "@/components/PageBanner";
import { schedule } from "@/data/schedule";
import { THEMES, THEME_NAMES, type Theme } from "@/lib/participants/import";
import "./shortlist.css";

export const revalidate = 300; // saving in the admin panel refreshes it immediately

export const metadata: Metadata = {
  title: "Shortlisted teams",
  description: "The teams shortlisted for the final round of CircuitX'26.",
};

type Row = { team_name: string; theme: Theme; bucket: "shortlist" | "waitlist"; waitlist_rank: number | null; leader_name: string | null };
type Data = { published: false } | { published: true; message: string | null; rows: Row[] };

/** Public key only (no cookies), so the page stays cacheable. Visitors only ever get what the database function allows. */
async function load(): Promise<Data> {
  try {
    const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data: s } = await sb.from("shortlist_settings").select("is_published, message").eq("key", "shortlist").maybeSingle();
    if (!s?.is_published) return { published: false };
    const { data } = await sb.rpc("get_public_shortlist");
    return { published: true, message: s.message ?? null, rows: (data ?? []) as Row[] };
  } catch {
    return { published: false };
  }
}

const pad = (n: number) => String(n).padStart(2, "0");
const day = (title: string) => schedule.find((s) => s.title === title)?.day;

function Card({ n, name, leader, theme, bucket }: { n: number | string; name: string; leader: string | null; theme: Theme; bucket: "shortlist" | "waitlist" }) {
  return (
    <li className="sl-card">
      <span className="sl-no">{typeof n === "number" ? pad(n) : n}</span>
      <div>
        <h3>{name}</h3>
        {leader && <p className="sl-leader"><span>Team leader</span>{leader}</p>}
        <div className="sl-tags">
          <span className="sl-tag th">{theme}</span>
          <span className={`sl-tag st-${bucket}`}>{bucket === "waitlist" ? "Waitlisted" : "Shortlisted"}</span>
        </div>
      </div>
    </li>
  );
}

export default async function Shortlist() {
  const data = await load();
  const announceOn = day("Shortlist announced");
  const feeBy = day("Round 2 registrations close");

  return (
    <>
      <PageBanner art="santa" title="Shortlisted teams" intro="The teams moving on to the 16-hour final round of CircuitX'26." />
      <section className="sec sec-deep">
        <div className="wrap">
          {!data.published ? (
            <div className="sl-wait">
              <h2>Not announced yet</h2>
              <p>The shortlist will be published here{announceOn ? ` on ${announceOn}` : " soon"}. Check back then.</p>
            </div>
          ) : (
            <>
              {data.message && <p className="sl-note">{data.message}</p>}
              <p className="sl-lead">
                {data.rows.filter((r) => r.bucket === "shortlist").length} teams are shortlisted. Teams are listed alphabetically, and the order does not reflect any ranking.
              </p>

              {THEMES.map((th) => {
                const list = data.rows.filter((r) => r.bucket === "shortlist" && r.theme === th);
                return (
                  <div className={`sl-theme sl-${th}`} key={th}>
                    <div className="sl-head">
                      <p className="sl-code">{th === "CX01" ? "Theme 1" : "Theme 2"} · {th}</p>
                      <h2>{THEME_NAMES[th]}</h2>
                      <span>{list.length} {list.length === 1 ? "team" : "teams"}</span>
                    </div>
                    {list.length === 0 ? (
                      <p className="sl-empty">No teams listed yet.</p>
                    ) : (
                      <ol className="sl-grid">
                        {list.map((r, i) => <Card key={`${th}-${r.team_name}`} n={i + 1} name={r.team_name} leader={r.leader_name} theme={r.theme} bucket={r.bucket} />)}
                      </ol>
                    )}
                  </div>
                );
              })}

              {data.rows.some((r) => r.bucket === "waitlist") && (
                <div className="sl-theme sl-wl">
                  <div className="sl-head">
                    <p className="sl-code">Waitlist</p>
                    <h2>Next in line</h2>
                  </div>
                  <p className="sl-lead">If a shortlisted team withdraws or does not pay the Round 2 fee in time, the next waitlisted team in its theme is offered the place, in the order shown.</p>
                  {THEMES.map((th) => {
                    const list = data.rows
                      .filter((r) => r.bucket === "waitlist" && r.theme === th)
                      .sort((a, b) => (a.waitlist_rank ?? 99) - (b.waitlist_rank ?? 99) || a.team_name.localeCompare(b.team_name));
                    if (!list.length) return null;
                    return (
                      <div key={th} className={`sl-sub sl-${th}`}>
                        <h3 className="sl-subh">{th} · {THEME_NAMES[th]}</h3>
                        <ol className="sl-grid">
                          {list.map((r, i) => <Card key={`w-${th}-${r.team_name}`} n={r.waitlist_rank ?? `W${i + 1}`} name={r.team_name} leader={r.leader_name} theme={r.theme} bucket={r.bucket} />)}
                        </ol>
                      </div>
                    );
                  })}
                </div>
              )}

              <div className="sl-next">
                <h2>What happens next</h2>
                <p>Shortlisted teams will be contacted with the Round 2 fee details. The fee must be paid{feeBy ? ` by ${feeBy}` : " by the deadline"} to confirm your place in the final round.</p>
                <Link href="/portal" className="btn btn-go" style={{ marginTop: 18 }}><span>Open the participant portal</span></Link>
              </div>
            </>
          )}
        </div>
      </section>
    </>
  );
}
