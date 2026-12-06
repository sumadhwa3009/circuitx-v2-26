"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireAdmin } from "@/lib/auth/permissions";
import { createClient } from "@/lib/supabase/server";
import { event } from "@/config/event";
import { SURPRISE_DEFAULT, fromRow, type TimerRow } from "@/lib/timer";

const PATH = "/admincircuitx/timer";

function done(error?: string): never {
  revalidatePath(PATH);
  revalidatePath("/timer");
  redirect(error ? `${PATH}?error=${error}` : `${PATH}?saved=1`);
}

async function current() {
  const supabase = await createClient();
  const { data } = await supabase.from("event_timer").select("*").eq("key", "build").maybeSingle();
  if (!data) done("missing");
  return { supabase, settings: fromRow(data as TimerRow) };
}

export async function pauseTimer() {
  const admin = await requireAdmin("timer.manage");
  const { supabase, settings: s } = await current();
  if (s.pausedAt) done("paused");
  const now = Date.now();
  const eff = now - s.pausedMs;
  if (eff < s.start) done("notstarted");
  if (eff >= s.end) done("finished");
  const { error } = await supabase.from("event_timer").update({ paused_at: new Date(now).toISOString(), updated_by: admin.email }).eq("key", "build");
  if (error) done("failed");
  await supabase.from("audit_log").insert({ actor_email: admin.email, action: "timer.pause", entity: "event_timer", entity_id: "build" });
  done();
}

export async function resumeTimer() {
  const admin = await requireAdmin("timer.manage");
  const { supabase, settings: s } = await current();
  if (!s.pausedAt) done("notpaused");
  const pausedMs = s.pausedMs + (Date.now() - s.pausedAt);
  const { error } = await supabase.from("event_timer").update({ paused_at: null, paused_ms: pausedMs, updated_by: admin.email }).eq("key", "build");
  if (error) done("failed");
  await supabase.from("audit_log").insert({ actor_email: admin.email, action: "timer.resume", entity: "event_timer", entity_id: "build" });
  done();
}

/** Moves the end time. Positive minutes extend, negative minutes shorten. */
export async function adjustTimer(formData: FormData) {
  const admin = await requireAdmin("timer.manage");
  const minutes = Number(formData.get("minutes"));
  if (!Number.isInteger(minutes) || minutes === 0 || minutes < -120 || minutes > 240) done("minutes");
  const { supabase, settings: s } = await current();
  const end = s.end + minutes * 60_000;
  if (end <= s.start) done("invalid");
  const { error } = await supabase.from("event_timer").update({ end_at: new Date(end).toISOString(), updated_by: admin.email }).eq("key", "build");
  if (error) done("failed");
  await supabase.from("audit_log").insert({ actor_email: admin.email, action: "timer.adjust", entity: "event_timer", entity_id: "build", details: { minutes } });
  done();
}

/** The line shown on every timer screen. Empty clears it. */
export async function setTimerMessage(formData: FormData) {
  const admin = await requireAdmin("timer.manage");
  const text = String(formData.get("message") ?? "").trim().replace(/\s+/g, " ");
  if (text.length > 200) done("message");
  const { supabase } = await current();
  const { error } = await supabase.from("event_timer").update({ message: text || null, updated_by: admin.email }).eq("key", "build");
  if (error) done("failed");
  await supabase.from("audit_log").insert({ actor_email: admin.email, action: text ? "timer.message" : "timer.message_clear", entity: "event_timer", entity_id: "build", details: { text } });
  done();
}

/** Back to the original schedule from src/config/event.ts: not paused, no message. */
export async function resetTimer() {
  const admin = await requireAdmin("timer.manage");
  const { supabase } = await current();
  const { error } = await supabase.from("event_timer").update({
    start_at: new Date(Date.parse(event.build.start)).toISOString(),
    end_at: new Date(Date.parse(event.build.end)).toISOString(),
    surprise_at: new Date(Date.parse(SURPRISE_DEFAULT)).toISOString(),
    paused_at: null, paused_ms: 0, message: null, updated_by: admin.email,
  }).eq("key", "build");
  if (error) done("failed");
  await supabase.from("audit_log").insert({ actor_email: admin.email, action: "timer.reset", entity: "event_timer", entity_id: "build" });
  done();
}

/** Sets when the final phase starts (Indian time) and how long it lasts. The end time follows automatically. */
export async function setSchedule(formData: FormData) {
  const admin = await requireAdmin("timer.manage");
  const shape = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/;
  const startRaw = String(formData.get("start") ?? "");
  const surpriseRaw = String(formData.get("surprise") ?? "");
  const hours = Number(formData.get("hours"));

  if (!shape.test(startRaw)) done("start");
  const start = Date.parse(`${startRaw}:00+05:30`);
  if (Number.isNaN(start)) done("start");
  if (!(hours >= 1 && hours <= 24)) done("hours");
  const end = start + Math.round(hours * 3_600_000);

  let surprise: number | null = null;
  if (surpriseRaw) {
    if (!shape.test(surpriseRaw)) done("surprise");
    surprise = Date.parse(`${surpriseRaw}:00+05:30`);
    if (Number.isNaN(surprise) || surprise <= start || surprise >= end) done("surprise");
  }

  const { supabase } = await current();
  const { error } = await supabase.from("event_timer").update({
    start_at: new Date(start).toISOString(),
    end_at: new Date(end).toISOString(),
    surprise_at: surprise === null ? null : new Date(surprise).toISOString(),
    paused_at: null, paused_ms: 0, updated_by: admin.email, // a new schedule starts from a clean, running clock
  }).eq("key", "build");
  if (error) done("failed");
  await supabase.from("audit_log").insert({ actor_email: admin.email, action: "timer.schedule", entity: "event_timer", entity_id: "build", details: { startRaw, hours, surpriseRaw } });
  done();
}
