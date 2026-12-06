import { ExternalLink, Pause, Play, Plus, Minus } from "lucide-react";
import Link from "next/link";
import { requireAdmin } from "@/lib/auth/permissions";
import { createClient } from "@/lib/supabase/server";
import { fromRow, type TimerRow } from "@/lib/timer";
import { ActionForm, SubmitButton } from "@/components/ui/ActionForm";
import { adjustTimer, pauseTimer, resetTimer, resumeTimer, setSchedule, setTimerMessage } from "./actions";
import { TimerStatus } from "./TimerStatus";
import "./timer.css";

const ERRORS: Record<string, string> = {
  missing: "The timer row is missing in the database. Run the event_timer migration first.",
  paused: "The clock is already paused.",
  notpaused: "The clock is not paused.",
  notstarted: "The final phase has not started yet, so there is nothing to pause.",
  finished: "The final phase is already over.",
  minutes: "Enter a whole number of minutes between -120 and 240 (not 0).",
  invalid: "That would put the end time before the start time.",
  message: "Keep the message under 200 characters.",
  start: "Choose a valid start date and time.",
  hours: "The duration must be between 1 and 24 hours.",
  surprise: "The surprise time must fall between the start and the end, or be left empty.",
  failed: "Something went wrong. Please try again.",
};

const PRESETS = [5, 15, 30, 60];
const toIst = (ms: number) => new Date(ms + 330 * 60_000).toISOString().slice(0, 16); // value for a datetime-local box, in Indian time
const fmt = (ms: number) =>
  new Date(ms).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", hour: "numeric", minute: "2-digit", hour12: true });

export default async function TimerAdmin({ searchParams }: { searchParams: Promise<{ error?: string; saved?: string }> }) {
  await requireAdmin("timer.manage");
  const { error, saved } = await searchParams;
  const supabase = await createClient();
  const { data } = await supabase.from("event_timer").select("*").eq("key", "build").maybeSingle();
  const s = fromRow(data as TimerRow | null);
  const paused = s.pausedAt !== null;

  return (
    <>
      <div className="adm-ph">
        <div><h1>Build timer</h1><p className="amuted">Controls the live clock on the /timer screen. Changes reach every open screen within a second or two.</p></div>
        <Link href="/timer" target="_blank" className="ab ab-ghost"><ExternalLink size={16} aria-hidden="true" />Open the timer</Link>
      </div>
      {saved && <p className="aalert ok" role="status">Saved. The timer screens have been updated.</p>}
      {error && ERRORS[error] && <p className="aalert" role="alert">{ERRORS[error]}</p>}

      <div className="tgrid">
        <section className="tcard">
          <div className="tcard-top">
            <TimerStatus settings={s} />
            {paused ? (
              <ActionForm action={resumeTimer}><SubmitButton className="ab ab-pri" type="submit"><Play size={17} aria-hidden="true" />Resume the clock</SubmitButton></ActionForm>
            ) : (
              <ActionForm action={pauseTimer}><SubmitButton className="ab ab-ghost" type="submit"><Pause size={17} aria-hidden="true" />Pause the clock</SubmitButton></ActionForm>
            )}
          </div>
          <div className="tsched">
            <span>Starts <b>{fmt(s.start)}</b></span>
            <span>Ends <b>{fmt(s.end)}</b></span>
            {s.surprise !== null && <span>Surprise <b>{fmt(s.surprise)}</b></span>}
          </div>
          <p className="amuted">Pausing freezes the remaining time on every screen. Resuming continues from the same second.</p>
        </section>

        <section className="tcard">
          <h2>Start time and duration</h2>
          <p className="amuted">Change when the final phase starts (Indian time). The end time follows automatically. Before the start, every screen counts down to it; at the start it switches to the build clock by itself. Saving also clears any pause.</p>
          <ActionForm action={setSchedule} className="tform">
            <label className="tfield">Start
              <input className="ainput" type="datetime-local" name="start" defaultValue={toIst(s.start)} required />
            </label>
            <label className="tfield">Duration <small>Hours</small>
              <input className="ainput" type="number" name="hours" step="any" min={1} max={24} defaultValue={Number(((s.end - s.start) / 3_600_000).toFixed(2))} required />
            </label>
            <label className="tfield">Surprise <small>Optional</small>
              <input className="ainput" type="datetime-local" name="surprise" defaultValue={s.surprise !== null ? toIst(s.surprise) : ""} />
            </label>
            <SubmitButton className="ab ab-pri" type="submit">Save schedule</SubmitButton>
          </ActionForm>
        </section>

        <section className="tcard">
          <h2>Change the end time</h2>
          <p className="amuted">Use this when the event runs late or needs to finish early.</p>
          <div className="trow2">
            {PRESETS.map((m) => (
              <ActionForm action={adjustTimer} key={m}>
                <input type="hidden" name="minutes" value={m} />
                <SubmitButton className="ab ab-ghost ab-sm" type="submit"><Plus size={15} aria-hidden="true" />{m} min</SubmitButton>
              </ActionForm>
            ))}
            <ActionForm action={adjustTimer}>
              <input type="hidden" name="minutes" value={-5} />
              <SubmitButton className="ab ab-ghost ab-sm" type="submit"><Minus size={15} aria-hidden="true" />5 min</SubmitButton>
            </ActionForm>
          </div>
          <ActionForm action={adjustTimer} className="tform">
            <label className="tfield">Custom minutes <small>Negative shortens</small>
              <input className="ainput" type="number" name="minutes" step={1} min={-120} max={240} required placeholder="20" />
            </label>
            <SubmitButton className="ab ab-pri" type="submit">Apply</SubmitButton>
          </ActionForm>
        </section>

        <section className="tcard">
          <h2>Message on the screen</h2>
          <p className="amuted">One short line shown under the clock, for example &ldquo;Dinner is served in the cafeteria&rdquo;. Leave it empty and save to clear it.</p>
          <ActionForm action={setTimerMessage} className="tform wide">
            <label className="sr" htmlFor="tm-msg">Message</label>
            <input id="tm-msg" className="ainput" name="message" defaultValue={s.message ?? ""} maxLength={200} placeholder="Type a message for all participants" />
            <SubmitButton className="ab ab-pri" type="submit">Save message</SubmitButton>
          </ActionForm>
        </section>

        <details className="tdanger">
          <summary>Reset to the original schedule</summary>
          <ActionForm action={resetTimer}>
            <span className="amuted">Restores the start and end times from the website settings, un-pauses the clock and clears the message.</span>
            <SubmitButton className="ab ab-danger ab-sm" type="submit">Yes, reset the timer</SubmitButton>
          </ActionForm>
        </details>
      </div>
    </>
  );
}
