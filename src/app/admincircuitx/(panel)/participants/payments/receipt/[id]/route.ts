import { NextResponse } from "next/server";
import { can, getSession } from "@/lib/auth/permissions";
import { createClient } from "@/lib/supabase/server";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Permanent link for a payment receipt. Works only for signed-in admins; it hands out a fresh short-lived signed URL each time. */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { admin } = await getSession();
  if (!admin || !can(admin, "participants.manage")) return new NextResponse("Forbidden", { status: 403 });
  const { id } = await params;
  if (!UUID.test(id)) return new NextResponse("Not found", { status: 404 });

  const supabase = await createClient();
  const { data: pay } = await supabase.from("fee_payments").select("receipt_path").eq("id", id).maybeSingle();
  if (!pay) return new NextResponse("Not found", { status: 404 });
  const { data } = await supabase.storage.from("payment-receipts").createSignedUrl(pay.receipt_path, 120);
  if (!data?.signedUrl) return new NextResponse("Receipt not available", { status: 500 });
  return NextResponse.redirect(data.signedUrl, { headers: { "Cache-Control": "no-store" } });
}
