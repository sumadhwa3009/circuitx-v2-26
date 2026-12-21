import type { Metadata } from "next";
import Link from "next/link";
import { MessageCircle } from "lucide-react";
import { PageBanner } from "@/components/PageBanner";
import { GoogleSignInButton } from "@/components/auth/GoogleSignInButton";
import { SessionGuard } from "@/components/auth/SessionGuard";
import { POLICY } from "@/lib/session-policy";
import { createClient } from "@/lib/supabase/server";
import { THEME_NAMES, type Theme } from "@/lib/participants/import";
import { payment } from "@/config/event";
import { schedule } from "@/data/schedule";
import { EmailLinkForm } from "./EmailLinkForm";
import { PortalSignOut } from "./PortalSignOut";
import { FeeForm } from "./FeeForm";
import { ParticipantDetailsForm } from "./ParticipantDetailsForm";
import { PortalHero } from "./PortalHero";
import { MyPass } from "./MyPass";
import { FeedbackForm } from "./FeedbackForm";
import { XFactorCard, type XF } from "./XFactorCard";
import "./portal.css";
import "./portal-ui.css";

export const metadata: Metadata = { title: "Participant portal", robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";

type Team = { id: string; regn_id: string; name: string; theme: Theme; status: "shortlisted" | "waitlisted" | "confirmed" | "withdrawn"; fee_status: string; fee_due: number | null; is_test: boolean };
type Member = { id: string; full_name: string; email: string; phone: string; college: string | null; usn: string | null; is_leader: boolean };
type Pay = {
  id: string; amount: number; concession: boolean; ieee_member_id: string | null; ieee_participant_id: string | null; txn_id: string;
  receipt_path: string; status: "pending" | "approved" | "rejected"; review_note: string | null; created_at: string;
};

const rs = (n: number) => `₹${n.toLocaleString("en-IN")}`;
const when = (iso: string) => new Date(iso).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", hour: "numeric", minute: "2-digit", hour12: true });

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <>
      <PageBanner art="santa" title="Participant portal" intro="For shortlisted teams: your pass, your team details and the Round 2 fee." />
      <section className="sec"><div className="wrap portal">{children}</div></section>
    </>
  );
}

export default async function Portal({ searchParams }: { searchParams: Promise<{ reason?: string; error?: string }> }) {
  const { reason, error } = await searchParams;
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();

  if (!user) {
    return (
      <Shell>
        <div className="pr-card">
          {reason === "timeout" && <p className="pr-note">You were signed out after a period of inactivity. Please sign in again.</p>}
          {error === "auth" && <p className="pr-fail" role="alert">Sign-in failed. Please try again.</p>}
          <h2>Sign in to continue</h2>
          <p>Use the <b>same email address you registered with on Unstop</b>. Every member signs in with their own email to see their own pass. Any member can pay the fee for the whole team.</p>
          <GoogleSignInButton next="/portal" label="Sign in with Google" />
          <EmailLinkForm />
          <p className="pr-muted">By signing in you agree to the <Link className="link" href="/terms">Terms &amp; Conditions</Link> and the <Link className="link" href="/privacy">Privacy Policy</Link>.</p>
        </div>
      </Shell>
    );
  }

  await supabase.rpc("link_my_participant"); // first sign-in: match the verified email to the imported list
  const { data: me } = await supabase.from("participants").select("id, team_id, full_name").eq("user_id", user.id).maybeSingle();

  if (!me) {
    return (
      <Shell>
        <div className="pr-card">
          <div className="pr-user"><span>Signed in as <b>{user.email}</b></span><PortalSignOut label="Use a different account" /></div>
          <h2>We could not find your team</h2>
          <p>This email is not on the list of shortlisted or waitlisted teams. Please sign in with the email address you used to register on Unstop. If you registered with a different email, contact the organisers.</p>
        </div>
      </Shell>
    );
  }

  const [{ data: t }, { data: ms }, { data: ps }, { data: set }] = await Promise.all([
    supabase.from("participant_teams").select("id, regn_id, name, theme, status, fee_status, fee_due, is_test").eq("id", me.team_id).single(),
    supabase.from("participants").select("id, full_name, email, phone, college, usn, is_leader").eq("team_id", me.team_id).order("is_leader", { ascending: false }).order("full_name"),
    supabase.rpc("my_payments"), // admin-only columns are never sent to participants
    supabase.from("payment_settings").select("is_open, closes_at, closed_message, standard_amount, concession_amount").eq("key", "fee_payment").maybeSingle(),
  ]);
  const team = t as Team | null;
  if (!team) {
    return (
      <Shell>
        <div className="pr-card">
          <div className="pr-user"><span>Signed in as <b>{user.email}</b></span><PortalSignOut /></div>
          <h2>Something went wrong</h2>
          <p>We could not load your team right now. Please refresh the page, or contact the organisers if it keeps happening.</p>
        </div>
      </Shell>
    );
  }
  const members = (ms ?? []) as Member[];
  const mine = members.find((m) => m.id === me.id);
  const pays = (ps ?? []) as Pay[];
  const active = pays.find((p) => p.status === "approved" || p.status === "pending");
  const latest = pays[0];
  const canEditDetails = !pays.some((p) => p.status === "approved");
  const confirmedByAdmin = !active && (team.status === "confirmed" || team.fee_status === "paid" || team.fee_status === "waived");
  const confirmed = team.status !== "withdrawn" && (active?.status === "approved" || confirmedByAdmin || team.status === "confirmed");

  // only the signed-in person's own pass is ever fetched
  const { data: myCode } = confirmed ? await supabase.rpc("my_pass") : { data: null };
  const { data: xf } = confirmed ? await supabase.rpc("my_xfactor") : { data: null }; // hidden by the database until the reveal
  const { data: fb } = confirmed ? await supabase.rpc("feedback_state") : { data: null };
  const stage = team.status === "waitlisted" || team.status === "withdrawn" ? 0 : confirmed ? 4 : active?.status === "pending" ? 2 : 1;

  const open = !!set?.is_open && (!set.closes_at || Date.parse(set.closes_at) > Date.now());
  const deadline = schedule.find((s) => s.title === "Round 2 registrations close");
  const deadlineText = deadline ? `${deadline.day}, ${deadline.time}` : null;

  let receiptUrl: string | null = null;
  if (active?.receipt_path) {
    const { data: s } = await supabase.storage.from("payment-receipts").createSignedUrl(active.receipt_path, 3600);
    receiptUrl = s?.signedUrl ?? null;
  }
  const holder = active?.ieee_participant_id ? members.find((m) => m.id === active.ieee_participant_id)?.full_name : null;

  return (
    <Shell>
      <SessionGuard idleMs={POLICY.participant.idleMs} loginPath="/portal" area="participant" />
      <div className="pr-user"><span>Signed in as <b>{user.email}</b></span><PortalSignOut /></div>

      <PortalHero first={(mine?.full_name ?? me.full_name).split(" ")[0]} team={team.name} regn={team.regn_id} theme={`${team.theme} · ${THEME_NAMES[team.theme]}`} status={team.status} stage={stage} />

      {confirmed && fb?.open && !fb.submitted && <FeedbackForm />}
      {confirmed && fb?.submitted && <section className="pr-card"><p className="pr-ok"><b>Thank you for your feedback.</b> It helps us make the next CircuitX better. Your Participation E-Certificate will be made available soon.</p></section>}

      {typeof myCode === "string" && myCode && (
        <MyPass code={myCode} name={mine?.full_name ?? me.full_name} team={team.name} theme={team.theme} role={mine?.is_leader ? "Team leader" : "Team member"} />
      )}

      {confirmed && xf && <XFactorCard xf={xf as XF} />}

      <section className="pr-card">
        <h2>Your team</h2>
        <ul className="pr-members">
          {members.map((m) => (
            <li key={m.id}>
              <b>{m.full_name}</b>{m.id === me.id && <span className="pr-tag">You</span>}{m.is_leader && <span className="pr-tag">Leader</span>}
              {m.id === me.id && <small>{m.email} · {m.phone}</small>}
            </li>
          ))}
        </ul>
        <p className="pr-muted">{canEditDetails ? "Use Team details below to correct mobile numbers or institution and to add every member's USN / Student ID." : "Your payment has been approved, so team details are locked. Contact the organisers if any detail needs correction."}</p>
      </section>

      {canEditDetails && team.status !== "withdrawn" && <ParticipantDetailsForm members={members} />}

      <section className="pr-card" id="fee">
        <h2>Round 2 fee</h2>
        {team.is_test && <p className="pr-warn">This is a <b>test team</b>. Only admins can see it, it is hidden from the public shortlist, and the fee form works here even while payments are closed. Delete the team when you finish testing.</p>}
        {team.status === "waitlisted" ? (
          <p>Your team is on the waitlist. If a place opens up, the organisers will contact you and this page will show the fee form.</p>
        ) : team.status === "withdrawn" ? (
          <p>Your team is marked as withdrawn. Contact the organisers if this is a mistake.</p>
        ) : active?.status === "approved" ? (
          <>
            <p className="pr-ok"><b>Payment received.</b> Your team is confirmed for the final round.</p>
            <WhatsAppGroupLink />
            <dl className="pr-dl"><div><dt>Amount</dt><dd>{rs(active.amount)}</dd></div><div><dt>Transaction ID</dt><dd>{active.txn_id}</dd></div><div><dt>Submitted</dt><dd>{when(active.created_at)}</dd></div></dl>
          </>
        ) : active?.status === "pending" ? (
          <>
            <p className="pr-note"><b>Submitted and waiting for review.</b> The organisers will check your payment against Membership status and approve it. Join the official WhatsApp group for further communication and updates.</p>
            <WhatsAppGroupLink />
            <dl className="pr-dl">
              <div><dt>Amount</dt><dd>{rs(active.amount)}</dd></div>
              <div><dt>Transaction ID</dt><dd>{active.txn_id}</dd></div>
              {active.concession && <div><dt>IEEE membership</dt><dd>{active.ieee_member_id}{holder ? ` · ${holder}` : ""}</dd></div>}
              <div><dt>Submitted</dt><dd>{when(active.created_at)}</dd></div>
            </dl>
            {receiptUrl && <p><a className="link" href={receiptUrl} target="_blank" rel="noopener noreferrer">View the receipt you uploaded</a></p>}
          </>
        ) : confirmedByAdmin ? (
          <>
            <p className="pr-ok"><b>Your team is confirmed</b> for the final round. No payment is needed.</p>
            <WhatsAppGroupLink />
          </>
        ) : !(open || team.is_test) ? (
          <p>{set?.closed_message ?? "The Round 2 fee form is not accepting payments right now."}</p>
        ) : (
          <FeeForm
            team={{ id: team.id, name: team.name, theme: team.theme, regn: team.regn_id }}
            members={members.map((m) => ({ id: m.id, full_name: m.full_name, is_leader: m.is_leader, email: m.email, usn: m.usn }))}
            detailsComplete={members.every((m) => !!m.usn)}
            amounts={{ standard: set?.standard_amount ?? 1000, concession: set?.concession_amount ?? 750 }}
            due={team.fee_due}
            payment={{ qrImage: payment.qrImage, upiId: payment.upiId, payeeName: payment.payeeName }}
            deadline={deadlineText}
            note={latest?.status === "rejected" ? latest.review_note : null}
          />
        )}
      </section>
    </Shell>
  );
}

function WhatsAppGroupLink() {
  const url = payment.whatsappGroupUrl;
  if (!url) return null;
  return <a className="pr-whatsapp" href={url} target="_blank" rel="noopener noreferrer"><MessageCircle size={19} aria-hidden="true" /><span>Join the official WhatsApp group</span></a>;
}
