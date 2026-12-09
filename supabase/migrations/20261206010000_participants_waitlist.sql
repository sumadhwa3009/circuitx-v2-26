-- Waitlist support: teams can be 'waitlisted' (and promoted later). No cap on teams per theme.
-- Safe to run more than once.
alter table public.participant_teams drop constraint if exists participant_teams_status_check;
alter table public.participant_teams
  add constraint participant_teams_status_check check (status in ('shortlisted', 'waitlisted', 'confirmed', 'withdrawn'));

-- same import as before, but new teams start with the status in the file (shortlisted or waitlisted).
-- Existing teams keep their status, fee status and notes when a corrected file is uploaded.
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
    insert into public.participant_teams (regn_id, name, theme, ppt_url, status)
    values (t->>'regn_id', t->>'name', t->>'theme', nullif(t->>'ppt_url', ''),
            case when t->>'status' = 'waitlisted' then 'waitlisted' else 'shortlisted' end)
    on conflict (regn_id) do update
      set name = excluded.name, theme = excluded.theme, ppt_url = excluded.ppt_url
    returning id, (xmax = 0) into v_team, v_new;
    if v_new then tc := tc + 1; else tu := tu + 1; end if;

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
