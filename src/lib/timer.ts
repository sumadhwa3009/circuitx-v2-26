import { event } from "@/config/event";

/** Shared by the public /timer page and the admin timer module. All times are epoch milliseconds. */
export type TimerSettings = {
  start: number;
  end: number;
  surprise: number | null;
  pausedAt: number | null; // set while paused
  pausedMs: number;        // total time spent paused so far
  message: string | null;
};

export type TimerRow = {
  start_at: string; end_at: string; surprise_at: string | null;
  paused_at: string | null; paused_ms: number | string; message: string | null;
};

export const TIMER_COLUMNS = "start_at, end_at, surprise_at, paused_at, paused_ms, message";
export const SURPRISE_DEFAULT = "2026-12-20T00:00:00+05:30";

/** Used when the database row is missing or unreachable, so the timer never goes blank. */
export const DEFAULT_TIMER: TimerSettings = {
  start: Date.parse(event.build.start),
  end: Date.parse(event.build.end),
  surprise: Date.parse(SURPRISE_DEFAULT),
  pausedAt: null,
  pausedMs: 0,
  message: null,
};

export function fromRow(r: TimerRow | null | undefined): TimerSettings {
  if (!r) return DEFAULT_TIMER;
  const start = Date.parse(r.start_at);
  const end = Date.parse(r.end_at);
  if (Number.isNaN(start) || Number.isNaN(end) || end <= start) return DEFAULT_TIMER;
  const surprise = r.surprise_at ? Date.parse(r.surprise_at) : NaN;
  const pausedAt = r.paused_at ? Date.parse(r.paused_at) : NaN;
  return {
    start, end,
    surprise: Number.isNaN(surprise) ? null : surprise,
    pausedAt: Number.isNaN(pausedAt) ? null : pausedAt,
    pausedMs: Number(r.paused_ms) || 0,
    message: r.message?.trim() ? r.message.trim() : null,
  };
}

/** The clock the timer runs on: frozen while paused, and minus all earlier pauses. */
export const effectiveNow = (s: TimerSettings, real: number) => (s.pausedAt ?? real) - s.pausedMs;
