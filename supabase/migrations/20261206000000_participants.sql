-- Participants: shortlisted teams and people imported from the Unstop CSV. Admin-only for now (participant portal comes later).
-- Safe to run more than once.

create table if not exists public.import_batches (
  id uuid primary key default gen_random_uuid(),
  file_name text not null check (char_length(file_name) <= 200),
  uploaded_by text not null,
  teams_created int not null default 0,
  teams_updated int not null default 0,
  participants_created int not null default 0,
  participants_updated int not null default 0,
  created_at timestamptz not null default now()
);

create table if not exists public.participant_teams (
  id uuid primary key default gen_random_uuid(),
  regn_id text not null unique check (char_length(regn_id) between 1 and 40),
  name text not null check (char_length(name) between 1 and 120),
  theme text not null check (theme in ('CX01', 'CX02')),
  status text not null default 'shortlisted' check (status in ('shortlisted', 'confirmed', 'withdrawn')),
  fee_status text not null default 'pending' check (fee_status in ('pending', 'paid', 'waived')),
  ppt_url text check (char_length(ppt_url) <= 500),
  notes text check (char_length(notes) <= 1000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.participants (
  id uuid primary key default gen_random_uuid(),
  team_id uuid not null references public.participant_teams(id) on delete cascade,
  full_name text not null check (char_length(full_name) between 2 and 100),
  email text not null unique check (email = lower(email)),
  phone text not null check (phone ~ '^[6-9][0-9]{9}$'),
  college text check (char_length(college) <= 150),
  is_leader boolean not null default false,
  ieee_member boolean,                                          -- filled in later by the fee form
  user_id uuid unique references auth.users(id) on delete set null, -- linked at first sign-in (participant portal)
  checked_in_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index if not exists participants_one_leader on public.participants (team_id) where is_leader;
create index if not exists participants_team_idx on public.participants (team_id);

drop trigger if exists trg_participant_teams_touch on public.participant_teams;
create trigger trg_participant_teams_touch before update on public.participant_teams
for each row execute function public.touch_updated_at();

drop trigger if exists trg_participants_touch on public.participants;
create trigger trg_participants_touch before update on public.participants
for each row execute function public.touch_updated_at();

-- ───────────── row level security: only admins with participants.manage ─────────────
alter table public.import_batches    enable row level security;
alter table public.participant_teams enable row level security;
alter table public.participants      enable row level security;

drop policy if exists ib_admin on public.import_batches;
create policy ib_admin on public.import_batches for all to authenticated
  using (public.has_permission('participants.manage')) with check (public.has_permission('participants.manage'));

drop policy if exists pt_admin on public.participant_teams;
create policy pt_admin on public.participant_teams for all to authenticated
  using (public.has_permission('participants.manage')) with check (public.has_permission('participants.manage'));

drop policy if exists pp_admin on public.participants;
create policy pp_admin on public.participants for all to authenticated
  using (public.has_permission('participants.manage')) with check (public.has_permission('participants.manage'));

grant select, insert, update, delete on public.import_batches, public.participant_teams, public.participants to authenticated;

-- ───────────── the import itself: one transaction, all or nothing ─────────────
-- payload: [{ regn_id, name, theme, ppt_url, members: [{ full_name, email, phone, college, is_leader }] }]
-- Teams are matched by regn_id and people by email, so re-uploading a corrected file updates instead of duplicating.
-- It never deletes anyone, and never touches status, fee status or notes.
create or replace function public.import_shortlist(payload jsonb, file_name text)
returns jsonb
language plpgsql security invoker set search_path = '' as $$
declare
  t jsonb; m jsonb;
  v_team uuid; v_new boolean;
  tc int := 0; tu int := 0; pc int := 0; pu int := 0;
begin
  if not public.has_permission('participants.manage') then
    raise exception 'not allowed';
  end if;
  if jsonb_typeof(payload) <> 'array' then
    raise exception 'payload must be an array';
  end if;

  for t in select * from jsonb_array_elements(payload) loop
    insert into public.participant_teams (regn_id, name, theme, ppt_url)
    values (t->>'regn_id', t->>'name', t->>'theme', nullif(t->>'ppt_url', ''))
    on conflict (regn_id) do update
      set name = excluded.name, theme = excluded.theme, ppt_url = excluded.ppt_url
    returning id, (xmax = 0) into v_team, v_new;
    if v_new then tc := tc + 1; else tu := tu + 1; end if;

    -- the file decides who leads this team now
    update public.participants set is_leader = false where team_id = v_team and is_leader;

    for m in select * from jsonb_array_elements(t->'members') loop
      insert into public.participants (team_id, full_name, email, phone, college, is_leader)
      values (v_team, m->>'full_name', m->>'email', m->>'phone', nullif(m->>'college', ''), coalesce((m->>'is_leader')::boolean, false))
      on conflict (email) do update
        set team_id = excluded.team_id, full_name = excluded.full_name, phone = excluded.phone,
            college = excluded.college, is_leader = excluded.is_leader
      returning (xmax = 0) into v_new;
      if v_new then pc := pc + 1; else pu := pu + 1; end if;
    end loop;
  end loop;

  insert into public.import_batches (file_name, uploaded_by, teams_created, teams_updated, participants_created, participants_updated)
  values (file_name, coalesce(auth.jwt()->>'email', 'unknown'), tc, tu, pc, pu);

  return jsonb_build_object('teams_created', tc, 'teams_updated', tu, 'participants_created', pc, 'participants_updated', pu);
end $$;

revoke execute on function public.import_shortlist(jsonb, text) from public, anon;
grant execute on function public.import_shortlist(jsonb, text) to authenticated;
