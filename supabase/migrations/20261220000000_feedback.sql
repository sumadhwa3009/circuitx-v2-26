-- Event feedback: one response per participant, collected through the portal. Safe to run again.
create table if not exists public.feedback_settings (
  key text primary key default 'feedback',
  is_open boolean not null default false,
  updated_by text, updated_at timestamptz not null default now()
);
insert into public.feedback_settings (key) values ('feedback') on conflict (key) do nothing;

create table if not exists public.feedback_responses (
  participant_id uuid primary key references public.participants(id) on delete cascade,  -- one per person
  team_id uuid not null references public.participant_teams(id) on delete cascade,
  r_overall smallint not null check (r_overall between 1 and 5),
  r_organisation smallint not null check (r_organisation between 1 and 5),
  r_venue smallint not null check (r_venue between 1 and 5),
  r_food smallint not null check (r_food between 1 and 5),
  r_freedom smallint not null check (r_freedom between 1 and 5),
  r_support smallint not null check (r_support between 1 and 5),
  would_return text not null check (would_return in ('yes','maybe','no')),
  liked text check (char_length(liked) <= 1000),
  improve text check (char_length(improve) <= 1000),
  comments text check (char_length(comments) <= 1000),
  submitted_at timestamptz not null default now()
);
alter table public.feedback_settings enable row level security;
alter table public.feedback_responses enable row level security;
drop policy if exists fbs_admin on public.feedback_settings;
drop policy if exists fbr_admin on public.feedback_responses;
-- admins only; participants reach feedback only through the two functions below
create policy fbs_admin on public.feedback_settings for all to authenticated using (public.has_permission('participants.manage')) with check (public.has_permission('participants.manage'));
create policy fbr_admin on public.feedback_responses for all to authenticated using (public.has_permission('participants.manage')) with check (public.has_permission('participants.manage'));
grant select, insert, update, delete on public.feedback_settings, public.feedback_responses to authenticated;

create or replace function public.feedback_state() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'open', coalesce((select is_open from public.feedback_settings where key = 'feedback'), false),
    'submitted', exists (select 1 from public.feedback_responses f join public.participants p on p.id = f.participant_id where p.user_id = auth.uid()));
$$;

create or replace function public.submit_feedback(p jsonb) returns text
language plpgsql security definer set search_path = '' as $$
declare r record; n int;
begin
  select pp.id, pp.team_id, t.status, t.fee_status into r from public.participants pp
    join public.participant_teams t on t.id = pp.team_id where pp.user_id = auth.uid();
  if not found then return 'not_allowed'; end if;
  if r.status = 'withdrawn' or not (r.status = 'confirmed' or r.fee_status in ('paid','waived')) then return 'not_allowed'; end if;
  if not coalesce((select is_open from public.feedback_settings where key = 'feedback'), false) then return 'closed'; end if;
  insert into public.feedback_responses (participant_id, team_id, r_overall, r_organisation, r_venue, r_food, r_freedom, r_support, would_return, liked, improve, comments)
  values (r.id, r.team_id, (p->>'overall')::smallint, (p->>'organisation')::smallint, (p->>'venue')::smallint, (p->>'food')::smallint,
          (p->>'freedom')::smallint, (p->>'support')::smallint, p->>'would_return',
          nullif(btrim(p->>'liked'), ''), nullif(btrim(p->>'improve'), ''), nullif(btrim(p->>'comments'), ''))
  on conflict (participant_id) do nothing;
  get diagnostics n = row_count;
  return case when n = 1 then 'ok' else 'already' end;
end $$;
revoke execute on function public.feedback_state(), public.submit_feedback(jsonb) from public, anon;
grant execute on function public.feedback_state(), public.submit_feedback(jsonb) to authenticated;
