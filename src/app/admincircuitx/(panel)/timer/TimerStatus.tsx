"use client";
import { useEffect, useState } from "react";
import { effectiveNow, type TimerSettings } from "@/lib/timer";

const pad = (n: number) => String(n).padStart(2, "0");
const hms = (ms: number) => {
  const s = Math.max(0, Math.floor(ms / 1000));
  return `${pad(Math.floor(s / 3600))}:${pad(Math.floor((s % 3600) / 60))}:${pad(s % 60)}`;
};

/** Live read-out for the admin page (uses this device's clock; the public timer uses the server's). */
export function TimerStatus({ settings }: { settings: TimerSettings }) {
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    const tick = () => setNow(Date.now());
    tick();
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, []);

  if (now === null) return <div className="ts-read"><b>--:--:--</b><span>Loading</span></div>;
  const eff = effectiveNow(settings, now);
  const paused = settings.pausedAt !== null;
  const phase = eff < settings.start ? "before" : eff < settings.end ? "live" : "after";
  const label = paused ? "Paused" : phase === "before" ? "Not started" : phase === "live" ? "Running" : "Finished";
  const sub = phase === "before" ? "until the final phase begins" : phase === "live" ? "left in the final phase" : "the final phase is over";
  const ms = phase === "before" ? settings.start - eff : phase === "live" ? settings.end - eff : 0;

  return (
    <div className="ts-read">
      <span className={`apill ${paused ? "" : phase === "live" ? "approved" : phase === "after" ? "rejected" : ""}`}>{label}</span>
      <b>{hms(ms)}</b>
      <span>{sub}</span>
    </div>
  );
}
