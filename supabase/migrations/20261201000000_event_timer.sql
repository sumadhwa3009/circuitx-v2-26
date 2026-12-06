-- Build timer: one shared row that every /timer screen follows, controlled from the admin panel.
-- Safe to run more than once: it only adds what is missing and never overwrites the saved schedule.
create table if not exists public.event_timer (
  key text primary key default 'build',
  start_at timestamptz not null,
  end_at timestamptz not null check (end_at > start_at),
  surprise_at timestamptz,
  paused_at timestamptz,                                      -- set while the clock is paused
  paused_ms bigint not null default 0 check (paused_ms >= 0), -- total time spent paused so far
  message text check (char_length(message) <= 200),           -- optional line shown on the timer screen
  updated_by text,
  updated_at timestamptz not null default now()
);

drop trigger if exists trg_event_timer_touch on public.event_timer;
create trigger trg_event_timer_touch before update on public.event_timer
for each row execute function public.touch_updated_at();

alter table public.event_timer enable row level security;

drop policy if exists et_public_select on public.event_timer;
drop policy if exists et_admin_insert on public.event_timer;
drop policy if exists et_admin_update on public.event_timer;

create policy et_public_select on public.event_timer for select to anon, authenticated using (true);
create policy et_admin_insert on public.event_timer for insert to authenticated
  with check (public.has_permission('timer.manage'));
create policy et_admin_update on public.event_timer for update to authenticated
  using (public.has_permission('timer.manage')) with check (public.has_permission('timer.manage'));

grant select on public.event_timer to anon;
grant select, insert, update on public.event_timer to authenticated;

-- original schedule (editable later from the admin panel; "Reset" restores these)
insert into public.event_timer (key, start_at, end_at, surprise_at, updated_by) values
  ('build', '2026-12-19T17:00:00+05:30', '2026-12-20T09:00:00+05:30', '2026-12-20T00:00:00+05:30', 'seed')
on conflict (key) do nothing;

-- live updates to every open timer screen
do $$ begin
  alter publication supabase_realtime add table public.event_timer;
exception when duplicate_object then null; when undefined_object then null;
end $$;