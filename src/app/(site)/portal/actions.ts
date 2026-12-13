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
const TXN = /^[A-Za-z0-9][A-Za-z0-9\-_/]{5,39}$/;

type Db = Awaited<ReturnType<typeof createClient>>;

/** Checks shared by "start paying" and "submit": signed in, on a shortlisted team, every USN present, fee form open. */
async function paymentGate(supabase: Db) {
  const { data: { user } } = await supabase.auth.getUser(); // verified session; identity is never taken from the browser
  if (!user?.email) return { error: "Please sign in first." } as const;
  const email = user.email;

  const { data: me } = await supabase.from("participants").select("id, team_id").eq("user_id", user.id).maybeSingle();
  if (!me) return { error: "Your account is not linked to a shortlisted team." } as const;

  const { data: team } = await supabase.from("participant_teams").select("id, status, is_test").eq("id", me.team_id).maybeSingle();
  if (!team || team.status !== "shortlisted") return { error: "Your team is not open for fee payment." } as const;

  const { count: noUsn } = await supabase.from("participants").select("id", { count: "exact", head: true }).eq("team_id", team.id).is("usn", null);
  if (noUsn) return { error: "Add the USN / Student ID of every team member in the Team details section above before paying." } as const;

  const { data: open } = await supabase.rpc("payments_are_open");
  if (!open && !team.is_test) return { error: "The fee form is not accepting payments right now." } as const;

  return { userId: user.id, email, team } as const;
}

/** Runs before the receipt is uploaded, so a rejected attempt never leaves a stray image in storage. */
export async function precheckPayment(input: { txnId: string }): Promise<FeeResult> {
  const supabase = await createClient();
  const gate = await paymentGate(supabase);
  if ("error" in gate) return { ok: false, error: gate.error };

  const txnId = String(input?.txnId ?? "").trim();
  if (!TXN.test(txnId)) return { ok: false, fieldErrors: { txnId: "Enter the transaction ID / UTR (6 to 40 letters or digits)" } };
  const { data: used } = await supabase.rpc("txn_in_use", { p_txn: txnId });
  if (used) return { ok: false, fieldErrors: { txnId: "This transaction ID has already been submitted" } };
  return { ok: true };
}

/** Lets a team correct mobile numbers and institution and add USNs. The database allows only those three fields. */
export async function updateParticipantDetails(input: ParticipantDetailsInput[]): Promise<ParticipantDetailsResult> {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: "Please sign in first." };
  if (!Array.isArray(input) || input.length < 1 || input.length > 4) return { ok: false, error: "Could not verify your team members. Refresh the page and try again." };

  const { data: me } = await supabase.from("participants").select("team_id").eq("user_id", user.id).maybeSingle();
  if (!me) return { ok: false, error: "Your account is not linked to a team." };

  const { data: pays } = await supabase.rpc("my_payments");
  if (((pays ?? []) as { status: string }[]).some((p) => p.status === "approved")) {
    return { ok: false, error: "Your payment has been approved, so team details are locked. Please contact the organisers for any correction." };
  }

  const { data: members } = await supabase.from("participants").select("id").eq("team_id", me.team_id);
  const memberIds = new Set((members ?? []).map((member) => member.id));
  if (memberIds.size !== input.length || input.some((row) => !UUID.test(String(row.id ?? "")) || !memberIds.has(row.id)) || new Set(input.map((row) => row.id)).size !== input.length) {
    return { ok: false, error: "Your team changed. Refresh the page and try again." };
  }

  const errors: Record<string, string> = {};
  const seen = new Map<string, string>();
  const cleaned = input.map((row) => {
    const phone = String(row.phone ?? "").replace(/[\s-]/g, "").replace(/^(\+91|91|0)(?=\d{10}$)/, "");
    const usn = String(row.usn ?? "").trim().replace(/\s+/g, "").toUpperCase();
    const college = String(row.college ?? "").trim().replace(/\s+/g, " ");
    if (!/^[6-9]\d{9}$/.test(phone)) errors[`${row.id}.phone`] = "Enter a 10-digit Indian mobile number";
    if (usn && !/^[A-Z0-9/-]{2,30}$/.test(usn)) errors[`${row.id}.usn`] = "Enter a valid USN or student ID (letters, digits, / or -)";
    else if (usn) {
      if (seen.has(usn)) errors[`${row.id}.usn`] = "This USN is already entered for another member";
      seen.set(usn, row.id);
    }
    if (college.length > 150) errors[`${row.id}.college`] = "Keep this under 150 characters";
    return { id: row.id, phone, usn, college };
  });
  if (Object.keys(errors).length) return { ok: false, fieldErrors: errors };

  const { error } = await supabase.rpc("update_team_details", { payload: cleaned }); // one atomic save
  if (error) {
    if (error.message.includes("approved")) return { ok: false, error: "Your payment has been approved, so team details are locked. Please contact the organisers." };
    if (error.message.includes("duplicate usn")) return { ok: false, error: "Two members have the same USN." };
    return { ok: false, error: "Could not save your details. Please try again." };
  }
  revalidatePath("/portal");
  return { ok: true };
}

/**
 * Saves the team's fee payment for review. The amount is NOT taken from the browser:
 * the database decides it (balance due, concession or standard rate), and the same rules are enforced there.
 */
export async function submitPayment(input: FeeInput): Promise<FeeResult> {
  const supabase = await createClient();
  const gate = await paymentGate(supabase);
  if ("error" in gate) return { ok: false, error: gate.error };
  const { userId, email, team } = gate;

  const errors: Record<string, string> = {};
  const txnId = String(input.txnId ?? "").trim();
  if (!TXN.test(txnId)) errors.txnId = "Enter the transaction ID / UTR (6 to 40 letters or digits)";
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
    submitted_by: userId,
    submitted_by_email: email.toLowerCase(),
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
    if (error.message.includes("USN")) return { ok: false, error: "Add the USN / Student ID of every team member before paying." };
    return { ok: false, error: "Could not save your payment. Please try again." };
  }
  revalidatePath("/portal");
  return { ok: true };
}
