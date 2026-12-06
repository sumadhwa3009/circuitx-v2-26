"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import type { CSSProperties } from "react";
import { split } from "@/lib/time";
import { TIMER_COLUMNS, effectiveNow, fromRow, type TimerRow, type TimerSettings } from "@/lib/timer";
import { createClient } from "@/lib/supabase/client";
import { Snow } from "@/components/Snow";
import { Village } from "@/components/Art";
import { Logo } from "@/components/Logo";
import { GEM_COLORS } from "@/components/Gauntlet";
import { Confetti } from "./Confetti";

const SURPRISE_BANNER_MS = 10 * 60 * 1000;
const pad = (n: number) => String(n).padStart(2, "0");

/** Follows the admin's settings live (realtime), with a 30 second poll as a safety net. */
function useTimerSettings(initial: TimerSettings) {
  const [s, setS] = useState(initial);
  useEffect(() => {
    const sb = createClient();
    let dead = false;
    const pull = async () => {
      const { data } = await sb.from("event_timer").select(TIMER_COLUMNS).eq("key", "build").maybeSingle();
      if (!dead && data) setS(fromRow(data as TimerRow));
    };
    void pull();
    const poll = setInterval(pull, 30_000);
    const channel = sb
      .channel("event_timer_live")
      .on("postgres_changes", { event: "*", schema: "public", table: "event_timer" }, (p) => {
        if (p.new && "start_at" in p.new) setS(fromRow(p.new as TimerRow));
      })
      .subscribe();
    return () => { dead = true; clearInterval(poll); void sb.removeChannel(channel); };
  }, []);
  return s;
}

/**
 * Server-corrected clock. Ticks once per second.
 * Testing: open /timer?at=2026-12-20T08:49:30+05:30 to pretend it is that moment (the clock then runs normally from there).
 */
function useClock() {
  const offset = useRef(0);
  const [now, setNow] = useState<number | null>(null);
  const [synced, setSynced] = useState<boolean | null>(null);

  useEffect(() => {
    let dead = false;
    const fake = Date.parse(new URLSearchParams(location.search).get("at") ?? "");
    const demo = !Number.isNaN(fake);

    async function sync() {
      const ctl = new AbortController();
      const timeout = setTimeout(() => ctl.abort(), 4000);
      try {
        const t0 = performance.now();
        const res = await fetch("/api/time", { cache: "no-store", signal: ctl.signal });
        if (!res.ok) throw new Error("bad status");
        const { now: server } = (await res.json()) as { now: number };
        const rtt = performance.now() - t0;
        offset.current = server + rtt / 2 - Date.now(); // assume the reply took half the round trip
        if (!dead) setSynced(true);
      } catch {
        if (!dead) setSynced((p) => p ?? false); // keep the last good offset if we already had one
      } finally {
        clearTimeout(timeout);
      }
    }

    let last = 0;
    const tick = () => {
      const s = Math.floor((Date.now() + offset.current) / 1000) * 1000;
      if (s !== last) { last = s; setNow(s); }
    };

    let tickId = 0;
    let syncId = 0;
    const onVisible = () => { if (document.visibilityState === "visible") void sync(); };

    (async () => {
      if (demo) offset.current = fake - Date.now();
      else await sync();
      if (dead) return;
      tick();
      tickId = window.setInterval(tick, 200);
      if (!demo) {
        syncId = window.setInterval(sync, 5 * 60 * 1000);
        document.addEventListener("visibilitychange", onVisible);
      }
    })();

    return () => {
      dead = true;
      clearInterval(tickId);
      clearInterval(syncId);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, []);

  return { now, synced };
}

/** Keeps the projector / laptop awake while the page is open. */
function useWakeLock() {
  useEffect(() => {
    let lock: WakeLockSentinel | null = null;
    const request = async () => {
      try { lock = (await navigator.wakeLock?.request("screen")) ?? null; } catch { /* not supported or denied */ }
    };
    const onVisible = () => { if (document.visibilityState === "visible") void request(); };
    void request();
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      document.removeEventListener("visibilitychange", onVisible);
      lock?.release().catch(() => {});
    };
  }, []);
}

export function TimerDisplay({ initial }: { initial: TimerSettings }) {
  const settings = useTimerSettings(initial);
  const { now } = useClock();
  useWakeLock();

  const { start, end, surprise, message } = settings;
  const total = end - start;
  const paused = settings.pausedAt !== null;
  const eff = now === null ? null : effectiveNow(settings, now); // frozen while paused

  const phase = eff === null ? "sync" : eff < start ? "before" : eff < end ? "live" : "after";
  const ms = eff === null ? 0 : phase === "before" ? start - eff : phase === "live" ? end - eff : 0;
  const remSec = Math.floor(ms / 1000);
  const t = split(ms);
  const hours = t.days * 24 + t.hours;

  const elapsed = eff === null ? 0 : Math.min(Math.max(eff - start, 0), total);
  const pct = (elapsed / total) * 100;

  const live = phase === "live";
  const tone = paused ? "amber" : live ? (remSec <= 3600 ? "ember" : remSec <= 3 * 3600 ? "amber" : "emerald") : phase === "after" ? "amber" : "emerald";
  const final = live && !paused && remSec <= 10;
  const pulse = live && !paused && remSec <= 600;
  const surpriseOn = live && eff !== null && surprise !== null && eff >= surprise && eff < surprise + SURPRISE_BANNER_MS;

  const shownMessage = surpriseOn ? "Midnight. The surprise begins now." : message;

  // party poppers when the clock runs out while someone is watching
  const [confetti, setConfetti] = useState(false);
  const endConfetti = useCallback(() => setConfetti(false), []);
  const prevPhase = useRef(phase);
  useEffect(() => {
    if (prevPhase.current === "live" && phase === "after") setConfetti(true);
    prevPhase.current = phase;
  }, [phase]);

  const lead =
    phase === "sync" ? "Syncing the clock"
    : phase === "after" ? "The final phase is over"
    : paused ? "The clock is paused"
    : phase === "before" ? "The final phase begins in"
    : "Time left in the final phase";

  const cells: [string, string][] = phase === "sync"
    ? [["--", "Hours"], ["--", "Minutes"], ["--", "Seconds"]]
    : [[pad(hours), "Hours"], [pad(t.minutes), "Minutes"], [pad(t.seconds), "Seconds"]];

  const marks = [
    { label: "Start", at: start, cls: "first" },
    ...(surprise !== null && surprise > start && surprise < end ? [{ label: "Surprise", at: surprise, cls: "" }] : []),
    { label: "Stop building", at: end, cls: "last" },
  ];

  return (
    <div className="tm" data-tone={tone} data-pulse={pulse ? "1" : "0"} data-paused={paused ? "1" : "0"}>
      <div className="tm-grid" aria-hidden="true" />
      <Snow density={0.8} />

      <header className="tm-top">
        <Logo height={130} priority />
      </header>

      <div className="tm-main">
        {phase === "after" ? (
          <div className="tm-end">
            <h1>Time&apos;s up.</h1>
            <p>Teams, stop building your projects. Thank you for building through the night.</p>
          </div>
        ) : (
          <>
            <p className="tm-lead">{lead}</p>
            <div className="tm-clock" role="timer" aria-live="off" aria-label={phase === "sync" ? "Loading" : `${hours} hours ${t.minutes} minutes ${t.seconds} seconds`}>
              {cells.map(([v, l], i) => (
                <div className="tm-unit" key={l}>
                  <div className="tm-cell"><b>{v}</b><span>{l}</span></div>
                  {i < cells.length - 1 && <i className="tm-sep" aria-hidden="true">:</i>}
                </div>
              ))}
            </div>
          </>
        )}


        <div className="tm-track-wrap">
          <div className="tm-track" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(pct)} aria-label="Final phase progress">
            <div className="tm-line" />
            <div className="tm-fill" style={{ width: `${pct}%` }} />
            {GEM_COLORS.map((c, i) => {
              const at = ((i + 1) / GEM_COLORS.length) * 100;
              return (
                <span
                  key={c}
                  className={`gem-pin${pct >= at - 0.0001 ? " lit" : ""}`}
                  style={{ left: `${at}%`, top: "50%", "--g": c } as CSSProperties}
                />
              );
            })}
          </div>
          <div className="tm-marks" aria-hidden="true">
            {marks.map((m) => (
              <span key={m.label} className={`tm-mark ${m.cls}`} style={{ left: `${((m.at - start) / total) * 100}%` }}>{m.label}</span>
            ))}
          </div>
        </div>

      </div>

      <Village className="tm-village" />

      {shownMessage && <p className={`tm-msg${surpriseOn ? " is-surprise" : ""}`} role="status">{shownMessage}</p>}

      {confetti && <Confetti onDone={endConfetti} />}

      {final && (
        <div className="tm-final" aria-hidden="true">
          <b key={remSec}>{remSec}</b>
        </div>
      )}
    </div>
  );
}