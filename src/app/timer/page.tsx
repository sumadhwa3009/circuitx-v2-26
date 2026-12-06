import type { Metadata } from "next";
import { createClient } from "@supabase/supabase-js";
import { DEFAULT_TIMER, TIMER_COLUMNS, fromRow, type TimerRow, type TimerSettings } from "@/lib/timer";
import { TimerDisplay } from "./TimerDisplay";
import "./timer.css";

export const dynamic = "force-dynamic"; // always start from the latest admin settings

export const metadata: Metadata = {
  title: "Build timer",
  description: "The live 16-hour build clock for CircuitX'26.",
  robots: { index: false, follow: false },
};

async function load(): Promise<TimerSettings> {
  try {
    const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data } = await sb.from("event_timer").select(TIMER_COLUMNS).eq("key", "build").maybeSingle();
    return fromRow(data as TimerRow | null);
  } catch {
    return DEFAULT_TIMER;
  }
}

export default async function TimerPage() {
  const initial = await load();
  return (
    <main id="main">
      <TimerDisplay initial={initial} />
    </main>
  );
}
