-- Adds the X-Factor feedback rating after the initial feedback migration.
-- Existing responses intentionally remain NULL: no X-Factor score is inferred for past submissions.

alter table public.feedback_responses
  add column if not exists r_xfactor smallint check (r_xfactor between 1 and 5);

create or replace function public.submit_feedback(p jsonb) returns text
language plpgsql security definer set search_path = '' as $$
declare r record; n int;
begin
  select pp.id, pp.team_id, t.status, t.fee_status into r from public.participants pp
    join public.participant_teams t on t.id = pp.team_id where pp.user_id = auth.uid();
  if not found then return 'not_allowed'; end if;
  if r.status = 'withdrawn' or not (r.status = 'confirmed' or r.fee_status in ('paid','waived')) then return 'not_allowed'; end if;
  if not coalesce((select is_open from public.feedback_settings where key = 'feedback'), false) then return 'closed'; end if;
  if coalesce(p->>'xfactor', '') !~ '^[1-5]$' then return 'invalid'; end if;

  insert into public.feedback_responses (participant_id, team_id, r_overall, r_organisation, r_venue, r_food, r_freedom, r_xfactor, r_support, would_return, liked, improve, comments)
  values (r.id, r.team_id, (p->>'overall')::smallint, (p->>'organisation')::smallint, (p->>'venue')::smallint, (p->>'food')::smallint,
          (p->>'freedom')::smallint, (p->>'xfactor')::smallint, (p->>'support')::smallint, p->>'would_return',
          nullif(btrim(p->>'liked'), ''), nullif(btrim(p->>'improve'), ''), nullif(btrim(p->>'comments'), ''))
  on conflict (participant_id) do nothing;
  get diagnostics n = row_count;
  return case when n = 1 then 'ok' else 'already' end;
end $$;

revoke execute on function public.submit_feedback(jsonb) from public, anon;
grant execute on function public.submit_feedback(jsonb) to authenticated;
