"use server";
import { revalidatePath } from "next/cache";
import { requireAdmin } from "@/lib/auth/permissions";
import { createClient } from "@/lib/supabase/server";

export type Scan = { result: "ok" | "limit" | "undone" | "nothing" | "not_found" | "not_confirmed" | "error"; name?: string; team?: string; used?: number; max?: number; per_team?: boolean };

export async function scanPass(code: string, checkpoint: string): Promise<Scan> {
  await requireAdmin("checkin.manage");
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("scan_pass", { p_code: String(code).slice(0, 200), p_checkpoint: String(checkpoint) });
  if (error) return { result: "error" };
  revalidatePath("/admincircuitx/checkin");
  return data as Scan;
}

export async function undoScan(code: string, checkpoint: string): Promise<Scan> {
  await requireAdmin("checkin.manage");
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("undo_scan", { p_code: String(code).slice(0, 200), p_checkpoint: String(checkpoint) });
  if (error) return { result: "error" };
  revalidatePath("/admincircuitx/checkin");
  return data as Scan;
}

export async function saveItem(formData: FormData) {
  const admin = await requireAdmin("participants.manage");
  const key = String(formData.get("key") ?? "");
  const label = String(formData.get("label") ?? "").trim().replace(/\s+/g, " ");
  const max = Number(formData.get("max"));
  if (label.length < 2 || label.length > 40 || !Number.isInteger(max) || max < 1 || max > 20) return;
  const row = { label, max_per_person: max, per_team: formData.get("mode") === "team", is_active: formData.get("active") === "on" };
  const supabase = await createClient();
  if (key) await supabase.from("checkpoints").update(row).eq("key", key);
  else {
    const slug = label.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || `item-${Date.now()}`;
    const { data: last } = await supabase.from("checkpoints").select("sort").order("sort", { ascending: false }).limit(1).maybeSingle();
    await supabase.from("checkpoints").insert({ ...row, key: slug, sort: (last?.sort ?? 0) + 1 });
  }
  await supabase.from("audit_log").insert({ actor_email: admin.email, action: key ? "checkin.item_update" : "checkin.item_add", entity: "checkpoints", entity_id: key || label, details: row });
  revalidatePath("/admincircuitx/checkin");
}
