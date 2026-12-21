"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireAdmin } from "@/lib/auth/permissions";
import { createClient } from "@/lib/supabase/server";

const PATH = "/admincircuitx/participants/feedback";

export async function setFeedbackOpen(formData: FormData) {
  const admin = await requireAdmin("participants.manage");
  const open = formData.get("open") === "true";
  const supabase = await createClient();
  const { error } = await supabase.from("feedback_settings").update({ is_open: open, updated_by: admin.email, updated_at: new Date().toISOString() }).eq("key", "feedback");
  if (error) redirect(`${PATH}?error=failed`);
  await supabase.from("audit_log").insert({ actor_email: admin.email, action: open ? "feedback.open" : "feedback.close", entity: "feedback_settings", entity_id: "feedback" });
  revalidatePath(PATH); revalidatePath("/portal");
  redirect(`${PATH}?saved=1`);
}
