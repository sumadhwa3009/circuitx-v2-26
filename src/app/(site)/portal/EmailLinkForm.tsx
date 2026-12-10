"use client";
import { useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { Spinner } from "@/components/ui/Spinner";

/** Fallback for people without a Google account: a one-time sign-in link sent to their email. */
export function EmailLinkForm() {
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  async function send(e: React.FormEvent) {
    e.preventDefault();
    const addr = email.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(addr)) { setErr("Enter a valid email address."); return; }
    setBusy(true); setErr(null);
    const { error } = await createClient().auth.signInWithOtp({
      email: addr,
      options: { emailRedirectTo: `${location.origin}/auth/callback?next=${encodeURIComponent("/portal")}` },
    });
    setBusy(false);
    if (error) setErr("Could not send the link. Please try again in a minute.");
    else setSent(true);
  }

  if (sent) return <p className="pr-ok" role="status">We sent a sign-in link to <b>{email.trim().toLowerCase()}</b>. Open it on this device. Check your spam folder if it does not arrive.</p>;

  return (
    <form className="pr-email" onSubmit={send} noValidate>
      <label htmlFor="pr-email">Or get a sign-in link by email</label>
      <div>
        <input id="pr-email" type="email" inputMode="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="the email you registered with" />
        <button className="btn btn-line btn-sm" type="submit" disabled={busy} aria-busy={busy}><span>{busy && <Spinner />}Send link</span></button>
      </div>
      {err && <span className="pr-err" role="alert">{err}</span>}
    </form>
  );
}
