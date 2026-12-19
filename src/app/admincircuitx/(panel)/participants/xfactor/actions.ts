"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireAdmin } from "@/lib/auth/permissions";
import { createClient } from "@/lib/supabase/server";

const PATH = "/admincircuitx/participants/xfactor";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function done(error?: string): never { revalidatePath(PATH); redirect(error ? `${PATH}?error=${error}` : `${PATH}?saved=1`); }

export async function assignXfactor(formData: FormData) {
  const admin = await requireAdmin("participants.manage");
  const team = String(formData.get("team") ?? ""), xf = String(formData.get("xfactor") ?? "");
  if (!UUID.test(team) || (xf && !UUID.test(xf))) done("failed");
  const supabase = await createClient();
  const { error } = xf
    ? await supabase.from("team_xfactors").upsert({ team_id: team, xfactor_id: xf }, { onConflict: "team_id" })
    : await supabase.from("team_xfactors").delete().eq("team_id", team);
  if (error) done("failed");
  await supabase.from("audit_log").insert({ actor_email: admin.email, action: "xfactor.assign", entity: "team_xfactors", entity_id: team, details: { xfactor: xf || null } });
  done();
}

export async function saveXfactorSettings(formData: FormData) {
  const admin = await requireAdmin("participants.manage");
  const row = { revealed: formData.get("revealed") === "on", auto_at_surprise: formData.get("auto") === "on", updated_by: admin.email, updated_at: new Date().toISOString() };
  const supabase = await createClient();
  const { error } = await supabase.from("xfactor_settings").update(row).eq("key", "xfactor");
  if (error) done("failed");
  await supabase.from("audit_log").insert({ actor_email: admin.email, action: "xfactor.settings", entity: "xfactor_settings", entity_id: "xfactor", details: row });
  revalidatePath("/portal");
  done();
}
