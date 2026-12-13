"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireAdmin } from "@/lib/auth/permissions";
import { createClient } from "@/lib/supabase/server";
import { MAX_ROWS, THEMES, buildImport, type Issue, type RawRow } from "@/lib/participants/import";

const PATH = "/admincircuitx/participants";

export type ImportSummary = { teamsCreated: number; teamsUpdated: number; participantsCreated: number; participantsUpdated: number };
export type ImportResult = { ok: true; summary: ImportSummary } | { ok: false; error?: string; issues?: Issue[] };

/** Saves the shortlist. The browser already previewed it, but every check runs again here before anything is written. */
export async function importShortlist(input: { rows: RawRow[]; fileName: string }): Promise<ImportResult> {
  const admin = await requireAdmin("participants.manage");
  if (!input || !Array.isArray(input.rows) || input.rows.length === 0) return { ok: false, error: "The file has no rows." };
  if (input.rows.length > MAX_ROWS) return { ok: false, error: `The file has too many rows (limit ${MAX_ROWS}).` };

  const rows: RawRow[] = input.rows.map((r) =>
    Object.fromEntries(Object.entries(r ?? {}).slice(0, 60).map(([k, v]) => [String(k).slice(0, 120), String(v ?? "").slice(0, 1000)])),
  );
  const preview = buildImport(rows);
  if (preview.errors > 0) return { ok: false, issues: preview.issues };
  if (preview.teams.length === 0) return { ok: false, error: "No shortlisted teams were found in the file." };

  const fileName = String(input.fileName ?? "shortlist.csv").slice(0, 200);
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("import_shortlist", { payload: preview.teams, file_name: fileName });
  if (error) {
    const clash = error.code === "23505" ? "Some of these people or teams already exist with conflicting details." : "Could not save the import. Nothing was changed.";
    return { ok: false, error: clash };
  }
  const d = (data ?? {}) as Record<string, number>;
  const summary: ImportSummary = {
    teamsCreated: d.teams_created ?? 0, teamsUpdated: d.teams_updated ?? 0,
    participantsCreated: d.participants_created ?? 0, participantsUpdated: d.participants_updated ?? 0,
  };
  await supabase.from("audit_log").insert({ actor_email: admin.email, action: "participants.import", entity: "participant_teams", details: { fileName, ...summary } });
  revalidatePath(PATH, "layout");
  return { ok: true, summary };
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function updateTeam(formData: FormData) {
  const admin = await requireAdmin("participants.manage");
  const id = String(formData.get("id") ?? "");
  const back = `${PATH}/${id}`;
  if (!UUID.test(id)) redirect(PATH);

  const status = String(formData.get("status") ?? "");
  const theme = String(formData.get("theme") ?? "");
  const fee = String(formData.get("fee_status") ?? "");
  const notes = String(formData.get("notes") ?? "").trim();
  if (!["shortlisted", "waitlisted", "confirmed", "withdrawn"].includes(status)) redirect(`${back}?error=status`);
  if (!(THEMES as string[]).includes(theme)) redirect(`${back}?error=theme`);
  if (!["pending", "paid", "waived"].includes(fee)) redirect(`${back}?error=fee`);
  if (notes.length > 1000) redirect(`${back}?error=notes`);

  const supabase = await createClient();
  const { error } = await supabase.from("participant_teams").update({ status, theme, fee_status: fee }).eq("id", id);
  if (error) redirect(`${back}?error=failed`);
  // notes live in their own admin-only table, so participants can never read them
  if (notes) {
    const { error: ne } = await supabase.from("participant_team_notes").upsert({ team_id: id, notes, updated_by: admin.email }, { onConflict: "team_id" });
    if (ne) redirect(`${back}?error=failed`);
  } else {
    await supabase.from("participant_team_notes").delete().eq("team_id", id);
  }
  await supabase.from("audit_log").insert({ actor_email: admin.email, action: "participants.team_update", entity: "participant_teams", entity_id: id, details: { status, theme, fee } });
  revalidatePath(PATH, "layout");
  redirect(`${back}?saved=1`);
}

/** Changes the email a person signs in with (for people who registered with one email and use another account). */
export async function updateParticipantEmail(formData: FormData) {
  const admin = await requireAdmin("participants.manage");
  const id = String(formData.get("id") ?? "");
  const team = String(formData.get("team") ?? "");
  if (!UUID.test(id) || !UUID.test(team)) redirect(PATH);
  const back = `${PATH}/${team}`;
  const email = String(formData.get("email") ?? "").trim().toLowerCase();
  if (email.length > 200 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) redirect(`${back}?error=email`);

  const supabase = await createClient();
  // user_id is cleared so the person links again, with the new email, the next time they sign in
  const { error } = await supabase.from("participants").update({ email, user_id: null }).eq("id", id).eq("team_id", team);
  if (error) redirect(`${back}?error=${error.code === "23505" ? "emailtaken" : "failed"}`);
  await supabase.from("audit_log").insert({ actor_email: admin.email, action: "participants.email_change", entity: "participants", entity_id: id, details: { email } });
  revalidatePath(PATH, "layout");
  redirect(`${back}?saved=1`);
}

/** Deletes one team and its members for good. The form asks for confirmation first. */
export async function deleteTeam(formData: FormData) {
  const admin = await requireAdmin("participants.manage");
  const id = String(formData.get("id") ?? "");
  if (!UUID.test(id)) redirect(PATH);
  const supabase = await createClient();
  const { data: team } = await supabase.from("participant_teams").select("name, regn_id").eq("id", id).maybeSingle();
  if (!team) redirect(PATH);
  const { error } = await supabase.from("participant_teams").delete().eq("id", id); // members go with it
  if (error) redirect(`${PATH}/${id}?error=failed`);
  await supabase.from("audit_log").insert({ actor_email: admin.email, action: "participants.team_delete", entity: "participant_teams", entity_id: id, details: { name: team.name, regn_id: team.regn_id } });
  revalidatePath(PATH, "layout");
  redirect(`${PATH}?deleted=1`);
}

/** Removes every team and participant, for clearing test data before the real import. Needs the word DELETE typed in. */
export async function clearParticipants(formData: FormData) {
  const admin = await requireAdmin("participants.manage");
  if (String(formData.get("confirm") ?? "").trim() !== "DELETE") redirect(`${PATH}/import?error=confirm`);
  const supabase = await createClient();
  const { count } = await supabase.from("participant_teams").select("id", { count: "exact", head: true });
  const { error } = await supabase.from("participant_teams").delete().neq("id", "00000000-0000-0000-0000-000000000000");
  if (error) redirect(`${PATH}/import?error=failed`);
  await supabase.from("audit_log").insert({ actor_email: admin.email, action: "participants.clear_all", entity: "participant_teams", details: { teams: count ?? 0 } });
  revalidatePath(PATH, "layout");
  redirect(`${PATH}?cleared=1`);
}

// ───────────── public shortlist page ─────────────
const PUB = `${PATH}/publish`;

function pubDone(error?: string): never {
  revalidatePath(PATH, "layout");
  revalidatePath("/shortlist");
  redirect(error ? `${PUB}?error=${error}` : `${PUB}?saved=1`);
}

/** Switches the public Shortlist page on or off. */
export async function setShortlistPublished(formData: FormData) {
  const admin = await requireAdmin("participants.manage");
  const publish = formData.get("publish") === "true";
  const supabase = await createClient();
  const { data: s } = await supabase.from("shortlist_settings").select("published_at").eq("key", "shortlist").maybeSingle();
  if (!s) pubDone("missing");
  if (publish) {
    const { count } = await supabase.from("participant_teams").select("id", { count: "exact", head: true }).eq("is_test", false).in("status", ["shortlisted", "confirmed"]);
    if (!count) pubDone("empty");
  }
  const patch: Record<string, unknown> = { is_published: publish, updated_by: admin.email };
  if (publish && !s.published_at) patch.published_at = new Date().toISOString();
  const { error } = await supabase.from("shortlist_settings").update(patch).eq("key", "shortlist");
  if (error) pubDone("failed");
  await supabase.from("audit_log").insert({ actor_email: admin.email, action: publish ? "shortlist.publish" : "shortlist.unpublish", entity: "shortlist_settings", entity_id: "shortlist" });
  pubDone();
}

/** Whether the waitlist shows on the page, and an optional note above the list. */
export async function saveShortlistSettings(formData: FormData) {
  const admin = await requireAdmin("participants.manage");
  const showWaitlist = formData.get("show_waitlist") === "on";
  const message = String(formData.get("message") ?? "").trim();
  if (message.length > 300) pubDone("message");
  const supabase = await createClient();
  const { error } = await supabase.from("shortlist_settings").update({ show_waitlist: showWaitlist, message: message || null, updated_by: admin.email }).eq("key", "shortlist");
  if (error) pubDone("failed");
  await supabase.from("audit_log").insert({ actor_email: admin.email, action: "shortlist.settings", entity: "shortlist_settings", entity_id: "shortlist", details: { showWaitlist } });
  pubDone();
}

/** Position of each waitlisted team (1 = first to be promoted). Empty clears it. */
export async function saveWaitlistOrder(formData: FormData) {
  const admin = await requireAdmin("participants.manage");
  const updates: { id: string; rank: number | null }[] = [];
  for (const [key, raw] of formData.entries()) {
    if (!key.startsWith("rank_")) continue;
    const id = key.slice(5);
    const text = String(raw).trim();
    if (!UUID.test(id)) continue;
    if (text === "") { updates.push({ id, rank: null }); continue; }
    const rank = Number(text);
    if (!Number.isInteger(rank) || rank < 1 || rank > 99) pubDone("rank");
    updates.push({ id, rank });
  }
  const supabase = await createClient();
  for (const u of updates) {
    const { error } = await supabase.from("participant_teams").update({ waitlist_rank: u.rank }).eq("id", u.id).eq("status", "waitlisted");
    if (error) pubDone("failed");
  }
  await supabase.from("audit_log").insert({ actor_email: admin.email, action: "shortlist.waitlist_order", entity: "participant_teams", details: { teams: updates.length } });
  pubDone();
}

// ───────────── fee payments ─────────────
const PAY = `${PATH}/payments`;

function payDone(error?: string): never {
  revalidatePath(PATH, "layout");
  revalidatePath("/portal");
  redirect(error ? `${PAY}?error=${error}` : `${PAY}?saved=1`);
}

const istInput = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/;

/** Open or close the fee form, set the closing time and the two amounts. */
export async function savePaymentSettings(formData: FormData) {
  const admin = await requireAdmin("participants.manage");
  const open = formData.get("is_open") === "on";
  const standard = Number(formData.get("standard_amount"));
  const concession = Number(formData.get("concession_amount"));
  const closesRaw = String(formData.get("closes_at") ?? "").trim();
  const message = String(formData.get("closed_message") ?? "").trim();
  if (!Number.isInteger(standard) || !Number.isInteger(concession) || standard < 1 || concession < 1 || standard > 5000 || concession > 5000) payDone("amount");
  if (concession > standard) payDone("concession");
  let closes: string | null = null;
  if (closesRaw) {
    if (!istInput.test(closesRaw)) payDone("closes");
    const ms = Date.parse(`${closesRaw}:00+05:30`);
    if (Number.isNaN(ms)) payDone("closes");
    closes = new Date(ms).toISOString();
  }
  if (message.length > 300) payDone("message");
  const supabase = await createClient();
  const patch: Record<string, unknown> = { is_open: open, closes_at: closes, standard_amount: standard, concession_amount: concession, updated_by: admin.email };
  if (message) patch.closed_message = message;
  const { error } = await supabase.from("payment_settings").update(patch).eq("key", "fee_payment");
  if (error) payDone("failed");
  await supabase.from("audit_log").insert({ actor_email: admin.email, action: "payments.settings", entity: "payment_settings", entity_id: "fee_payment", details: { open, standard, concession } });
  payDone();
}

/** Maps a database error from review_payment() to the message codes the Payments page understands. */
function reviewError(e: { code?: string; message: string }): string {
  if (e.code === "23505") return "conflict"; // the team already has another payment in progress
  if (e.message.includes("pay_state") || e.message.includes("pay_missing")) return "state";
  if (e.message.includes("pay_reason")) return "reason";
  if (e.message.includes("pay_due")) return "due";
  return "failed";
}

/** Payment received (and the IEEE concession checked, if claimed). Confirms the team. One database transaction. */
export async function approvePayment(formData: FormData) {
  await requireAdmin("participants.manage");
  const id = String(formData.get("id") ?? "");
  if (!UUID.test(id)) payDone("failed");
  const supabase = await createClient();
  const { error } = await supabase.rpc("review_payment", { p_id: id, p_action: "approve" });
  if (error) payDone(reviewError(error));
  payDone();
}

/** Not accepted. The reason is shown to the team; "amount now due" is for a failed concession (they pay only the difference). */
export async function rejectPayment(formData: FormData) {
  await requireAdmin("participants.manage");
  const id = String(formData.get("id") ?? "");
  if (!UUID.test(id)) payDone("failed");
  const reason = String(formData.get("reason") ?? "").trim().replace(/\s+/g, " ");
  if (reason.length < 3 || reason.length > 300) payDone("reason");
  const dueRaw = String(formData.get("due") ?? "").trim();
  let due: number | null = null;
  if (dueRaw) { due = Number(dueRaw); if (!Number.isInteger(due) || due < 1 || due > 5000) payDone("due"); }
  const supabase = await createClient();
  const { error } = await supabase.rpc("review_payment", { p_id: id, p_action: "reject", p_reason: reason, p_due: due });
  if (error) payDone(reviewError(error));
  payDone();
}

/** Undo a decision: the payment goes back to pending and the team's confirmation is reversed. */
export async function reopenPayment(formData: FormData) {
  await requireAdmin("participants.manage");
  const id = String(formData.get("id") ?? "");
  if (!UUID.test(id)) payDone("failed");
  const supabase = await createClient();
  const { error } = await supabase.rpc("review_payment", { p_id: id, p_action: "reopen" });
  if (error) payDone(reviewError(error));
  payDone();
}

/** Creates a hidden test team whose leader is the signed-in admin, to try the portal and fee form without touching real data. */
export async function createTestTeam(formData: FormData) {
  const admin = await requireAdmin("participants.manage");
  const second = String(formData.get("second") ?? "").trim().toLowerCase();
  if (second && (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(second) || second === admin.email.toLowerCase())) payDone("email");
  const supabase = await createClient();
  const regn = `TEST-${Date.now().toString(36).toUpperCase()}`;
  const { data: team, error } = await supabase.from("participant_teams")
    .insert({ regn_id: regn, name: "Test Team", theme: "CX01", status: "shortlisted", is_test: true }).select("id").single();
  if (error || !team) payDone("failed");
  const people = [
    { full_name: "Test Leader", email: admin.email.toLowerCase(), is_leader: true },
    ...(second ? [{ full_name: "Test Member", email: second, is_leader: false }] : []),
  ];
  // USNs are left empty on purpose, so the "add every member's USN before paying" rule can be tested too
  const { error: pe } = await supabase.from("participants").insert(people.map((p) => ({ ...p, team_id: team.id, phone: "9000000000", college: "Test" })));
  if (pe) {
    await supabase.from("participant_teams").delete().eq("id", team.id);
    payDone(pe.code === "23505" ? "testemail" : "failed");
  }
  await supabase.from("audit_log").insert({ actor_email: admin.email, action: "participants.test_team", entity: "participant_teams", entity_id: team.id });
  payDone();
}
