"use server";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";

export type FeeInput = {
  concession: boolean;
  ieeeMemberId?: string;
  ieeeParticipantId?: string;
  txnId: string;
  receiptPath: string;
  declared: boolean;
};
export type FeeResult = { ok: true } | { ok: false; error?: string; fieldErrors?: Record<string, string> };
export type ParticipantDetailsInput = { id: string; phone: string; usn: string; college: string };
export type ParticipantDetailsResult = { ok: true } | { ok: false; error?: string; fieldErrors?: Record<string, string> };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Lets a team correct only the portal fields that the database policy explicitly permits. */
export async function updateParticipantDetails(input: ParticipantDetailsInput[]): Promise<ParticipantDetailsResult> {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: "Please sign in first." };
  if (!Array.isArray(input) || input.length < 1 || input.length > 4) return { ok: false, error: "Could not verify your team members. Refresh the page and try again." };

  const { data: me } = await supabase.from("participants").select("team_id").eq("user_id", user.id).maybeSingle();
  if (!me) return { ok: false, error: "Your account is not linked to a team." };
  const { data: payment } = await supabase.from("fee_payments").select("id").eq("team_id", me.team_id).limit(1).maybeSingle();
  if (payment) return { ok: false, error: "Team details cannot be changed after payment submission. Please contact the organisers." };
  const { data: members } = await supabase.from("participants").select("id").eq("team_id", me.team_id);
  const memberIds = new Set((members ?? []).map((member) => member.id));
  if (memberIds.size !== input.length || input.some((row) => !UUID.test(String(row.id ?? "")) || !memberIds.has(row.id)) || new Set(input.map((row) => row.id)).size !== input.length) return { ok: false, error: "Your team changed. Refresh the page and try again." };

  const errors: Record<string, string> = {};
  const cleaned = input.map((row) => {
    const phone = String(row.phone ?? "").replace(/[\s-]/g, "").replace(/^(\+91|91|0)(?=\d{10}$)/, "");
    const usn = String(row.usn ?? "").trim().replace(/\s+/g, "").toUpperCase();
    const college = String(row.college ?? "").trim().replace(/\s+/g, " ");
    if (!/^[6-9]\d{9}$/.test(phone)) errors[`${row.id}.phone`] = "Enter a 10-digit Indian mobile number";
    if (!/^[A-Z0-9/-]{2,30}$/.test(usn)) errors[`${row.id}.usn`] = "Enter a valid USN or student ID";
    if (college.length > 150) errors[`${row.id}.college`] = "Keep this under 150 characters";
    return { id: row.id, phone, usn, college: college || null };
  });
  if (Object.keys(errors).length) return { ok: false, fieldErrors: errors };

  const results = await Promise.all(cleaned.map((row) => supabase.from("participants").update({ phone: row.phone, usn: row.usn, college: row.college }).eq("id", row.id).eq("team_id", me.team_id)));
  if (results.some((result) => result.error)) return { ok: false, error: "Could not save your details. Please try again." };
  revalidatePath("/portal");
  return { ok: true };
}

/**
 * Saves the team's fee payment for review. The amount is NOT taken from the browser:
 * the database decides it (balance due, concession or standard rate), and the same rules are enforced there.
 */
export async function submitPayment(input: FeeInput): Promise<FeeResult> {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser(); // verified session; identity is never taken from the browser
  if (!user?.email) return { ok: false, error: "Please sign in first." };

  const { data: me } = await supabase.from("participants").select("id, team_id").eq("user_id", user.id).maybeSingle();
  if (!me) return { ok: false, error: "Your account is not linked to a shortlisted team." };

  const { data: team } = await supabase.from("participant_teams").select("id, status, is_test").eq("id", me.team_id).maybeSingle();
  if (!team || team.status !== "shortlisted") return { ok: false, error: "Your team is not open for fee payment." };

  const { data: open } = await supabase.rpc("payments_are_open");
  if (!open && !team.is_test) return { ok: false, error: "The fee form is not accepting payments right now." };

  const errors: Record<string, string> = {};
  const txnId = String(input.txnId ?? "").trim();
  if (!/^[A-Za-z0-9][A-Za-z0-9\-_/]{5,39}$/.test(txnId)) errors.txnId = "Enter the transaction ID / UTR (6 to 40 letters or digits)";
  if (!input.receiptPath || !String(input.receiptPath).startsWith(`${team.id}/`)) errors.receipt = "Upload your payment receipt again";
  if (!input.declared) errors.declared = "Please accept the declaration";

  let ieeeId: string | null = null;
  let ieeeWho: string | null = null;
  if (input.concession) {
    ieeeId = String(input.ieeeMemberId ?? "").replace(/\s+/g, "");
    if (!/^[0-9]{6,10}$/.test(ieeeId)) errors.ieeeMemberId = "Enter the IEEE membership number (digits only, usually 8)";
    ieeeWho = String(input.ieeeParticipantId ?? "");
    if (!UUID.test(ieeeWho)) errors.ieeeParticipantId = "Choose whose membership this is";
    else {
      const { data: who } = await supabase.from("participants").select("id").eq("id", ieeeWho).eq("team_id", team.id).maybeSingle();
      if (!who) errors.ieeeParticipantId = "Choose a member of your team";
    }
  }
  if (Object.keys(errors).length) return { ok: false, fieldErrors: errors };

  const { error } = await supabase.from("fee_payments").insert({
    team_id: team.id,
    submitted_by: user.id,
    submitted_by_email: user.email.toLowerCase(),
    concession: !!input.concession,
    ieee_member_id: ieeeId,
    ieee_participant_id: ieeeWho,
    amount: 1, // placeholder: the database replaces it with the real amount
    txn_id: txnId,
    receipt_path: input.receiptPath,
  });
  if (error) {
    if (error.code === "23505") {
      if (error.message.includes("fee_txn_unique")) return { ok: false, fieldErrors: { txnId: "This transaction ID has already been submitted" } };
      return { ok: false, error: "A payment for your team is already submitted. Refresh the page to see its status." };
    }
    return { ok: false, error: "Could not save your payment. Please try again." };
  }
  revalidatePath("/portal");
  return { ok: true };
}
