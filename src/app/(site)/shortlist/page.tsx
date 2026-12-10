import type { Metadata } from "next";
import { createClient } from "@supabase/supabase-js";
import { PageBanner } from "@/components/PageBanner";
import { schedule } from "@/data/schedule";
import { ShortlistBoard, type Row } from "./ShortlistBoard";
import "./shortlist.css";

export const revalidate = 300; // saving in the admin panel refreshes it immediately

export const metadata: Metadata = {
  title: "Shortlisted teams",
  description: "The teams shortlisted for the final round of CircuitX'26.",
};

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

const day = (title: string) => schedule.find((s) => s.title === title)?.day;

export default async function Shortlist() {
  const data = await load();
  const announceOn = day("Shortlist announced");
  const feeBy = day("Round 2 registrations close");

  return (
    <>
      <PageBanner art="santa" title="The Survivors" intro="The teams moving on to the 16-hour final round of CircuitX'26." />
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
              <p className="sl-lead">Teams are listed alphabetically within each theme. The order does not reflect any ranking.</p>

              <ShortlistBoard rows={data.rows} />

              <div className="sl-next">
                <h2>What happens next</h2>
                <p>Shortlisted teams will be contacted with the Round 2 fee details. The fee must be paid{feeBy ? ` by ${feeBy}` : " by the deadline"} to confirm your place in the final round.</p>
              </div>
            </>
          )}
        </div>
      </section>
    </>
  );
}