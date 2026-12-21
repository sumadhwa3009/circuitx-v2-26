"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { Spinner } from "@/components/ui/Spinner";

const RATINGS = [
  ["overall", "Overall experience"], ["organisation", "How well the event was organised"], ["venue", "Venue and facilities"],
  ["food", "Food and refreshments"], ["freedom", "Choosing your own problem (no problem statements)"], ["xfactor", "X-Factor Idea and Implementation"], ["support", "Help from organisers and volunteers"],
] as const;

export function FeedbackForm() {
  const router = useRouter();
  const [v, setV] = useState<Record<string, number>>({});
  const [again, setAgain] = useState("");
  const [t, setT] = useState({ liked: "", improve: "", comments: "" });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (RATINGS.some(([k]) => !v[k]) || !again) { setErr("Please rate every line and answer the questions."); return; }
    setBusy(true); setErr(null);
    const { data, error } = await createClient().rpc("submit_feedback", { p: { ...v, would_return: again, ...t } });
    setBusy(false);
    if (error) setErr("Could not save your feedback. Please try again.");
    else if (data === "closed") setErr("Feedback is not open right now.");
    else if (data !== "ok" && data !== "already") setErr("Your feedback could not be accepted. Please refresh and try again.");
    else router.refresh(); // the portal then shows the thank-you
  }

  return (
    <section className="pr-card fb">
      <p className="pr-code">Required</p>
      <h2>How was CircuitX&apos;26?</h2>
      <p className="pr-muted">Takes about 2 minutes. Every participant fills this in on their own. Feedback will help improve future events.</p>
      <form onSubmit={submit} className="fb-form" noValidate>
        <p className="fb-hint">1 = poor, 5 = excellent</p>
        {RATINGS.map(([k, label]) => (
          <div key={k} role="radiogroup" aria-label={label} className="fb-row">
            <span>{label}</span>
            <span className="fb-stars">
              {[1, 2, 3, 4, 5].map((n) => (
                <button key={n} type="button" role="radio" aria-checked={v[k] === n} className={v[k] === n ? "on" : ""} onClick={() => setV((p) => ({ ...p, [k]: n }))}>{n}</button>
              ))}
            </span>
          </div>
        ))}
        <div role="radiogroup" aria-label="Would you attend CircuitX again" className="fb-row">
          <span>Would you attend CircuitX again?</span>
          <span className="fb-stars">
            {[["yes", "Yes"], ["maybe", "Maybe"], ["no", "No"]].map(([k, l]) => (
              <button key={k} type="button" role="radio" aria-checked={again === k} className={again === k ? "on wide" : "wide"} onClick={() => setAgain(k)}>{l}</button>
            ))}
          </span>
        </div>
        <label>What did you like most?<textarea rows={3} maxLength={1000} value={t.liked} onChange={(e) => setT({ ...t, liked: e.target.value })} /></label>
        <label>What should we improve?<textarea rows={3} maxLength={1000} value={t.improve} onChange={(e) => setT({ ...t, improve: e.target.value })} /></label>
        <label>Anything else?<textarea rows={2} maxLength={1000} value={t.comments} onChange={(e) => setT({ ...t, comments: e.target.value })} /></label>
        {err && <p className="pr-fail" role="alert">{err}</p>}
        <button className="btn btn-go" type="submit" disabled={busy} aria-busy={busy}><span>{busy && <Spinner />}{busy ? "Submitting…" : "Submit feedback"}</span></button>
      </form>
    </section>
  );
}
