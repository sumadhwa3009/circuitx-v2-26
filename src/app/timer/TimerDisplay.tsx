"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import type { CSSProperties } from "react";
import { Cinzel, Orbitron } from "next/font/google";
import { split } from "@/lib/time";
import { TIMER_COLUMNS, effectiveNow, fromRow, type TimerRow, type TimerSettings } from "@/lib/timer";
import { createClient } from "@/lib/supabase/client";
import { Snow } from "@/components/Snow";
import { Village } from "@/components/Art";
import { Logo } from "@/components/Logo";
import { GEM_COLORS } from "@/components/Gauntlet";
import { Confetti } from "./Confetti";
import "./timer-themes.css";

const cinzel = Cinzel({ subsets: ["latin"], weight: ["700", "900"], variable: "--font-cinzel", display: "swap" });
const orbitron = Orbitron({ subsets: ["latin"], weight: ["700", "900"], variable: "--font-orbitron", display: "swap" });

const SURPRISE_BANNER_MS = 10 * 60 * 1000;
const DOOM_VIDEO = "/videos/doom-web.mp4";
const THEME_KEY = "circuitx-timer-theme";
const pad = (n: number) => String(n).padStart(2, "0");

type Theme = "santa" | "doom";
const COPY = {
  santa: { sync: "Syncing the clock", after: "The final phase is over", paused: "The clock is paused", before: "The final phase begins in", live: "Time left in the final phase",
    endTitle: "Time's up.", endText: "Teams, stop building your projects. Thank you for building through the night." },
  doom: { sync: "Doom is stirring", after: "Doom has spoken", paused: "Doom is patient", before: "Doom awakens in", live: "Doom grants you",
    endTitle: "Doom has spoken", endText: "Hands off the keyboards. Thank you for building through the night." },
} as const;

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
        offset.current = server + rtt / 2 - Date.now();
        if (!dead) setSynced(true);
      } catch {
        if (!dead) setSynced((p) => p ?? false);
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

/** Santa / Doom. Remembered in this browser; other open /timer tabs follow. Changing plays a flash (Santa) or the full takeover (Doom). */
function useTheme() {
  const [theme, setThemeState] = useState<Theme>("santa");
  const [fx, setFx] = useState<"" | "xfactor" | "flipping">("");
  const ref = useRef<Theme>("santa");
  const timer = useRef(0);

  const play = useCallback((t: Theme) => {
    clearTimeout(timer.current);
    setFx(t === "doom" ? "xfactor" : "flipping");
    timer.current = window.setTimeout(() => setFx(""), t === "doom" ? 4300 : 800);
  }, []);

  const set = useCallback((t: Theme) => {
    if (ref.current === t) return;
    ref.current = t;
    setThemeState(t);
    play(t);
    try { localStorage.setItem(THEME_KEY, t); } catch { /* private mode */ }
  }, [play]);

  useEffect(() => {
    try {
      const saved = localStorage.getItem(THEME_KEY);
      if (saved === "doom" || saved === "santa") { ref.current = saved; setThemeState(saved); }
    } catch { /* ignore */ }
    const onStorage = (e: StorageEvent) => {
      const v = e.newValue;
      if (e.key === THEME_KEY && (v === "doom" || v === "santa") && v !== ref.current) { ref.current = v; setThemeState(v); play(v); }
    };
    window.addEventListener("storage", onStorage);
    return () => { window.removeEventListener("storage", onStorage); clearTimeout(timer.current); };
  }, [play]);

  return { theme, fx, set };
}

export function TimerDisplay({ initial }: { initial: TimerSettings }) {
  const settings = useTimerSettings(initial);
  const { now } = useClock();
  const { theme, fx, set: setTheme } = useTheme();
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

  const copy = COPY[theme];
  const shownMessage = surpriseOn ? (theme === "doom" ? "Midnight. Doom has arrived." : "Midnight. The surprise begins now.") : message;

  // Surprise reveal: switch to Doom automatically, once. The "already revealed" flag is shared by every open tab
  // (so a refresh or a second screen never re-triggers it, and a manual switch back to Santa stays). ?at= demos don't set it.
  const revealed = useRef<string | null>(null);
  useEffect(() => {
    if (surprise === null || eff === null) return;
    const key = `circuitx-timer-reveal-${surprise}`;
    const demo = !Number.isNaN(Date.parse(new URLSearchParams(location.search).get("at") ?? ""));
    if (live && eff >= surprise) {
      if (revealed.current === key) return;
      let seen = false;
      try { seen = !!localStorage.getItem(key); } catch { /* ignore */ }
      if (seen && !demo) { revealed.current = key; return; }
      revealed.current = key;
      if (!demo) { try { localStorage.setItem(key, "1"); } catch { /* ignore */ } }
      setTheme("doom");
    } else if (eff < surprise) {
      revealed.current = null;
      if (!demo) { try { localStorage.removeItem(key); } catch { /* ignore */ } }
    }
  }, [live, eff, surprise, setTheme]);

  // T toggles the theme
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey || (e.target as HTMLElement | null)?.closest("input, textarea")) return;
      if (e.key.toLowerCase() === "t") setTheme(theme === "santa" ? "doom" : "santa");
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [theme, setTheme]);

  // Doom clip plays only while Doom is showing. Retries on canplay / first interaction if the browser blocks autoplay.
  const vid = useRef<HTMLVideoElement>(null);
  const [vidBad, setVidBad] = useState(false);
  useEffect(() => {
    const v = vid.current;
    if (!v) return;
    if (theme !== "doom") { v.pause(); return; }
    v.muted = true; v.defaultMuted = true; v.loop = true; v.playsInline = true;
    if (!v.getAttribute("src")) { v.src = DOOM_VIDEO; v.load(); }
    const go = () => { v.play().catch((err) => console.warn("[timer] doom video play blocked:", err)); };
    go();
    v.addEventListener("canplay", go);
    window.addEventListener("pointerdown", go, { once: true });
    window.addEventListener("keydown", go, { once: true });
    return () => { v.removeEventListener("canplay", go); window.removeEventListener("pointerdown", go); window.removeEventListener("keydown", go); };
  }, [theme]);

  // party poppers when the clock runs out while someone is watching
  const [confetti, setConfetti] = useState(false);
  const endConfetti = useCallback(() => setConfetti(false), []);
  const prevPhase = useRef(phase);
  useEffect(() => {
    if (prevPhase.current === "live" && phase === "after") setConfetti(true);
    prevPhase.current = phase;
  }, [phase]);

  const lead = phase === "sync" ? copy.sync : phase === "after" ? copy.after : paused ? copy.paused : phase === "before" ? copy.before : copy.live;

  const cells: [string, string][] = phase === "sync"
    ? [["--", "Hours"], ["--", "Minutes"], ["--", "Seconds"]]
    : [[pad(hours), "Hours"], [pad(t.minutes), "Minutes"], [pad(t.seconds), "Seconds"]];

  const marks = [
    { label: "Start", at: start, cls: "first" },
    ...(surprise !== null && surprise > start && surprise < end ? [{ label: "Surprise", at: surprise, cls: "" }] : []),
    { label: "Stop building", at: end, cls: "last" },
  ];

  return (
    <div className={`tm ${cinzel.variable} ${orbitron.variable} ${fx}`} data-theme={theme} data-tone={tone} data-pulse={pulse ? "1" : "0"} data-paused={paused ? "1" : "0"}>
      <div className="tm-scenes" aria-hidden="true"><i /><i /><i /></div>
      <div className="tm-doom-bg" aria-hidden="true">
        <video ref={vid} muted loop playsInline preload="auto" hidden={vidBad} onError={(e) => { const c = e.currentTarget.error; console.warn("[timer] doom video error", c?.code, c?.message, DOOM_VIDEO); if (c?.code === 4) setVidBad(true); }} />
        <div className="tm-doom-tint" /><div className="tm-doom-pool" /><div className="tm-doom-scan" />
      </div>
      <div className="tm-grid" aria-hidden="true" />
      {theme === "santa" && <Snow density={0.8} />}

      <header className="tm-top">
        <Logo height={130} priority />
      </header>

      <div className="tm-theme" role="radiogroup" aria-label="Theme (press T)">
        {(["santa", "doom"] as const).map((k) => (
          <button key={k} type="button" role="radio" data-t={k} aria-checked={theme === k} onClick={() => setTheme(k)}>{k}</button>
        ))}
      </div>

      <div className="tm-main">
        {phase === "after" ? (
          <div className="tm-end">
            <h1>{copy.endTitle}</h1>
            <p>{copy.endText}</p>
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

      <div className="tm-flash" aria-hidden="true" />
      <div className="tm-takeover" aria-hidden="true"><div className="tm-takeover-glow" /><p>Doom has arrived</p></div>

      {confetti && <Confetti onDone={endConfetti} />}

      {final && (
        <div className="tm-final" aria-hidden="true">
          <b key={remSec}>{remSec}</b>
        </div>
      )}
    </div>
  );
}