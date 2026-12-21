import { NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";

export const dynamic = "force-dynamic";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const headers = { "Cache-Control": "no-store", "X-Robots-Tag": "noindex, nofollow", "Referrer-Policy": "no-referrer" };

/** True for a Supabase secret key (new "sb_secret_..." or the legacy service_role JWT); false for the public/anon key. */
function isSecretKey(k: string) {
  if (k.startsWith("sb_secret_")) return true;
  try { return JSON.parse(Buffer.from(k.split(".")[1], "base64url").toString()).role === "service_role"; } catch { return false; }
}

/**
 * Shareable receipt link: anyone who has the link can open that one receipt (for the accounts department).
 * The payment ID is a random UUID, so links cannot be guessed. The server-only secret key never reaches the browser.
 * Each visit gets a fresh signed URL that expires after 2 minutes.
 */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!UUID.test(id)) return new NextResponse("Not found", { status: 404, headers });

  const key = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim(); // stray spaces or a line break from pasting would make the key invalid
  if (!key) return new NextResponse("Receipt links are not set up", { status: 503, headers });
  if (!isSecretKey(key)) return new NextResponse("SUPABASE_SERVICE_ROLE_KEY is not the secret key. Use the secret / service_role key, not the publishable or anon key.", { status: 503, headers });
  const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!.trim(), key, { auth: { persistSession: false, autoRefreshToken: false } });

  const { data: pay, error } = await sb.from("fee_payments").select("receipt_path").eq("id", id).maybeSingle();
  if (error) {
    console.error("[receipt] lookup failed:", error.code, error.message);
    return new NextResponse(`Could not look up the receipt. Check the Supabase URL and secret key in Vercel. (${error.message})`, { status: 500, headers });
  }
  if (!pay) return new NextResponse("Not found", { status: 404, headers });
  const { data } = await sb.storage.from("payment-receipts").createSignedUrl(pay.receipt_path, 120);
  if (!data?.signedUrl) return new NextResponse("Receipt not available", { status: 500, headers });
  return NextResponse.redirect(data.signedUrl, { headers });
}