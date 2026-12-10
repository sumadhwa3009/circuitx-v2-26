import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { ActionForm, SubmitButton } from "@/components/ui/ActionForm";
import { approvePayment, createTestTeam, rejectPayment, reopenPayment, savePaymentSettings } from "../actions";

const ERRORS: Record<string, string> = {
  amount: "Amounts must be whole rupees between 1 and 5000.", concession: "The concession amount cannot be higher than the standard amount.",
  closes: "Choose a valid closing date and time.", message: "Keep the message under 300 characters.",
  state: "That payment was already reviewed. Refresh the page.", reason: "Give a short reason (3 to 300 characters) so the team knows what to fix.",
  due: "The amount due must be a whole number of rupees.", conflict: "That team already has another payment in progress.",
  email: "Enter a valid email address that is different from your own.",
  testemail: "That email already belongs to a team. Use another email, or delete that team first.",
  failed: "Something went wrong. Please try again.",
};
const FILTERS = ["pending", "approved", "rejected", "all"] as const;
const rs = (n: number) => `₹${n.toLocaleString("en-IN")}`;
const when = (iso: string) => new Date(iso).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", hour: "numeric", minute: "2-digit", hour12: true });
const toIst = (iso: string) => new Date(Date.parse(iso) + 330 * 60_000).toISOString().slice(0, 16);

type Pay = {
  id: string; team_id: string; amount: number; concession: boolean; ieee_member_id: string | null; txn_id: string; receipt_path: string;
  status: "pending" | "approved" | "rejected"; review_note: string | null; submitted_by_email: string; created_at: string; reviewed_by: string | null;
  participant_teams: { name: string; theme: string; regn_id: string } | null; participants: { full_name: string } | null;
};
type Unpaid = { id: string; name: string; theme: string; fee_due: number | null; participants: { full_name: string; phone: string; email: string; is_leader: boolean }[] };

export default async function Payments({ searchParams }: { searchParams: Promise<{ status?: string; error?: string; saved?: string }> }) {
  const sp = await searchParams;
  const filter = (FILTERS as readonly string[]).includes(sp.status ?? "") ? (sp.status as string) : "pending";
  const supabase = await createClient();

  const [{ data: set }, { data: rows }, { data: teams }] = await Promise.all([
    supabase.from("payment_settings").select("*").eq("key", "fee_payment").maybeSingle(),
    supabase.from("fee_payments").select("*, participant_teams(name, theme, regn_id), participants(full_name)").order("created_at", { ascending: false }),
    supabase.from("participant_teams").select("id, name, theme, fee_due, participants(full_name, phone, email, is_leader)").eq("status", "shortlisted").eq("is_test", false).order("name"),
  ]);
  const all = (rows ?? []) as unknown as Pay[];
  const counts = { pending: 0, approved: 0, rejected: 0, all: all.length };
  all.forEach((p) => { counts[p.status] += 1; });
  const list = filter === "all" ? all : all.filter((p) => p.status === filter);

  const busy = new Set(all.filter((p) => p.status !== "rejected").map((p) => p.team_id));
  const unpaid = ((teams ?? []) as unknown as Unpaid[]).filter((t) => !busy.has(t.id));

  const urls: Record<string, string> = {};
  if (list.length) {
    const { data: signed } = await supabase.storage.from("payment-receipts").createSignedUrls(list.map((p) => p.receipt_path), 3600);
    signed?.forEach((s) => { if (s.path && s.signedUrl) urls[s.path] = s.signedUrl; });
  }

  return (
    <>
      {sp.saved && <p className="aalert ok" role="status">Saved.</p>}
      {sp.error && ERRORS[sp.error] && <p className="aalert" role="alert">{ERRORS[sp.error]}</p>}

      {!set ? (
        <p className="aalert" role="alert">The payment settings are missing. Run the portal_payments migration first.</p>
      ) : (
        <section className="acard pt-settings">
          <div className="pt-pub-top">
            <div>
              <span className={`apill ${set.is_open ? "approved" : "rejected"}`}>{set.is_open ? "Accepting payments" : "Closed"}</span>
              <h2>Fee form</h2>
              <p className="amuted">Teams can submit payments only while this is open. Turn it on when you announce the shortlist.</p>
            </div>
          </div>
          <ActionForm action={savePaymentSettings} className="pt-form">
            <label className="acheck-pt"><input type="checkbox" name="is_open" defaultChecked={set.is_open} /><span><b>Accept payments</b><small>Shortlisted teams can open the form in the participant portal.</small></span></label>
            <div className="pt-row">
              <label className="pt-field">Standard fee (₹)<input className="ainput" type="number" name="standard_amount" min={1} max={5000} defaultValue={set.standard_amount} required /></label>
              <label className="pt-field">IEEE concession fee (₹)<input className="ainput" type="number" name="concession_amount" min={1} max={5000} defaultValue={set.concession_amount} required /></label>
              <label className="pt-field">Closes at <small>Indian time. Empty = no closing time</small><input className="ainput" type="datetime-local" name="closes_at" defaultValue={set.closes_at ? toIst(set.closes_at) : ""} /></label>
            </div>
            <label className="pt-field">Message shown when closed <small>Optional</small>
              <input className="ainput" name="closed_message" maxLength={300} defaultValue={set.closed_message} />
            </label>
            <div><SubmitButton className="ab ab-pri" type="submit">Save</SubmitButton></div>
          </ActionForm>
          <p className="amuted">The payment QR image, UPI ID and payee name are set in <code>src/config/event.ts</code> (the <code>payment</code> block).</p>
        </section>
      )}

      <section className="acard pt-settings">
        <h2>Test the fee form</h2>
        <p className="amuted">Creates a hidden test team with you (<i>the Google account you are signed in with</i>) as its leader. Open <b>/portal</b>, sign in with the same account and go through the whole form, even while payments are closed. The test team never appears on the public shortlist or in the counts. Approve or reject its payment here, then delete the team from its page.</p>
        <ActionForm action={createTestTeam} className="tform">
          <label className="pt-field">Second test email <small>Optional, to try a different member</small><input className="ainput" type="email" name="second" placeholder="another@gmail.com" /></label>
          <SubmitButton className="ab ab-ghost" type="submit">Create a test team</SubmitButton>
        </ActionForm>
      </section>

      <div className="astats mb">
        <div className={`astat ${counts.pending ? "warn" : ""}`}><span>To review</span><b>{counts.pending}</b></div>
        <div className="astat good"><span>Approved</span><b>{counts.approved}</b></div>
        <div className="astat"><span>Rejected</span><b>{counts.rejected}</b></div>
        <div className="astat"><span>Teams not yet paid</span><b>{unpaid.length}</b></div>
      </div>

      <div className="pt-chips" aria-label="Filter payments">
        {FILTERS.map((f) => <Link key={f} href={`/admincircuitx/participants/payments?status=${f}`} className={filter === f ? "on" : ""}>{f} ({counts[f]})</Link>)}
      </div>

      {list.length === 0 ? (
        <div className="acard pt-empty"><p>No {filter === "all" ? "" : filter} payments.</p></div>
      ) : (
        <div className="pt-paygrid">
          {list.map((p) => (
            <article key={p.id} className="acard pt-pay">
              <header>
                <div><b>{p.participant_teams?.name ?? "Team"}</b><small>{p.participant_teams?.theme} · Regn ID {p.participant_teams?.regn_id}</small></div>
                <span className={`apill ${p.status === "approved" ? "approved" : p.status === "rejected" ? "rejected" : ""}`}>{p.status}</span>
              </header>
              <dl className="pt-kv">
                <div><dt>Amount</dt><dd><b>{rs(p.amount)}</b>{p.concession && <span className="pt-tag th-CX02"> IEEE concession</span>}</dd></div>
                <div><dt>Transaction ID</dt><dd>{p.txn_id}</dd></div>
                <div><dt>Submitted</dt><dd>{when(p.created_at)} by {p.submitted_by_email}</dd></div>
                {p.concession && <div className="pt-ieee"><dt>IEEE membership</dt><dd><b>{p.ieee_member_id}</b> · {p.participants?.full_name ?? "member removed"}<small>Check this number in the IEEE Membership Validator: the member must hold PES or CAS membership.</small></dd></div>}
                {p.review_note && <div><dt>Note to team</dt><dd>{p.review_note}</dd></div>}
              </dl>
              {urls[p.receipt_path] ? (
                <a href={urls[p.receipt_path]} target="_blank" rel="noopener noreferrer" className="pt-thumb" aria-label="Open the receipt in a new tab">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={urls[p.receipt_path]} alt="Payment receipt" loading="lazy" />
                </a>
              ) : <p className="amuted">Receipt image not found.</p>}

              {p.status === "pending" ? (
                <div className="pt-decide">
                  <ActionForm action={approvePayment}><input type="hidden" name="id" value={p.id} /><SubmitButton className="ab ab-ok" type="submit">Approve and confirm the team</SubmitButton></ActionForm>
                  <details className="pt-danger">
                    <summary>Reject</summary>
                    <ActionForm action={rejectPayment}>
                      <input type="hidden" name="id" value={p.id} />
                      <label className="pt-field">Reason shown to the team<input className="ainput" name="reason" required minLength={3} maxLength={300} placeholder="e.g. Amount does not match the receipt" /></label>
                      <label className="pt-field">Amount now due (₹) <small>Only if the concession is not valid: they pay just the difference</small><input className="ainput" type="number" name="due" min={1} max={5000} placeholder="250" /></label>
                      <SubmitButton className="ab ab-danger ab-sm" type="submit">Reject payment</SubmitButton>
                    </ActionForm>
                  </details>
                </div>
              ) : (
                <ActionForm action={reopenPayment}><input type="hidden" name="id" value={p.id} /><SubmitButton className="ab ab-ghost ab-sm" type="submit">Undo, back to pending</SubmitButton></ActionForm>
              )}
            </article>
          ))}
        </div>
      )}

      {unpaid.length > 0 && (
        <details className="acard pt-unpaid">
          <summary>Shortlisted teams without a payment ({unpaid.length})</summary>
          <ul>
            {unpaid.map((t) => {
              const lead = t.participants.find((m) => m.is_leader) ?? t.participants[0];
              return <li key={t.id}><b>{t.name}</b> <small>{t.theme}{t.fee_due ? ` · owes ₹${t.fee_due}` : ""}</small>{lead && <span className="amuted"> {lead.full_name} · <a href={`tel:${lead.phone}`}>{lead.phone}</a> · {lead.email}</span>}</li>;
            })}
          </ul>
        </details>
      )}
    </>
  );
}
