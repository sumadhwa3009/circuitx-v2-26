"use server";
import { requireAdmin } from "@/lib/auth/permissions";
import { createClient } from "@/lib/supabase/server";
import type { PayStatus } from "@/lib/participants/payments";

export type ExportTeam = {
  id: string; regn_id: string; name: string; theme: string; status: string; fee_status: string; fee_due: number | null;
  participants: { id: string; full_name: string; email: string; phone: string; is_leader: boolean }[];
};
export type ExportPay = {
  id: string; team_id: string; amount: number; concession: boolean; ieee_member_id: string | null; ieee_participant_id: string | null;
  txn_id: string; receipt_path: string; status: PayStatus; review_note: string | null; submitted_by_email: string;
  created_at: string; reviewed_by: string | null; reviewed_at: string | null; receipt_url: string | null;
};

export async function getPaymentExport(): Promise<{ teams: ExportTeam[]; pays: ExportPay[] }> {
  await requireAdmin("participants.manage");
  const supabase = await createClient();
  const [t, p] = await Promise.all([
    supabase.from("participant_teams")
      .select("id, regn_id, name, theme, status, fee_status, fee_due, participants(id, full_name, email, phone, is_leader)")
      .eq("is_test", false).order("theme").order("name"),
    supabase.from("fee_payments").select("*").order("created_at"),
  ]);
  if (t.error || p.error) throw new Error("Could not load payments");

  const all = (p.data ?? []) as ExportPay[];
  const paidIds = new Set(all.map((x) => x.team_id));
  const teams = ((t.data ?? []) as ExportTeam[]).filter((x) => paidIds.has(x.id) || x.status === "shortlisted" || x.status === "confirmed");
  const ids = new Set(teams.map((x) => x.id));
  const pays = all.filter((x) => ids.has(x.team_id));

  const urls = new Map<string, string>();
  if (pays.length) {
    const { data } = await supabase.storage.from("payment-receipts").createSignedUrls(pays.map((x) => x.receipt_path), 600);
    data?.forEach((s) => { if (s.path && s.signedUrl) urls.set(s.path, s.signedUrl); });
  }
  return { teams, pays: pays.map((x) => ({ ...x, receipt_url: urls.get(x.receipt_path) ?? null })) };
}
