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
  const { error } = await supabase.from("participant_teams").update({ status, theme, fee_status: fee, notes: notes || null }).eq("id", id);
  if (error) redirect(`${back}?error=failed`);
  await supabase.from("audit_log").insert({ actor_email: admin.email, action: "participants.team_update", entity: "participant_teams", entity_id: id, details: { status, theme, fee } });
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
    const { count } = await supabase.from("participant_teams").select("id", { count: "exact", head: true }).in("status", ["shortlisted", "confirmed"]);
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
