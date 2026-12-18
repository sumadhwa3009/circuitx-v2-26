-- Editable items with a limit per person (or per team). Run after 20261215000000_passes_checkin.sql. Safe to run again.
alter table public.checkpoints add column if not exists max_per_person int not null default 1 check (max_per_person between 1 and 20);
alter table public.checkpoints add column if not exists per_team boolean not null default false;  -- true = the limit is shared by the whole team (e.g. sleeping bags)
alter table public.participant_scans add column if not exists qty int not null default 1;

-- admins who manage participants can edit the item list
drop policy if exists cp_admin on public.checkpoints;
create policy cp_admin on public.checkpoints for all to authenticated
  using (public.has_permission('participants.manage')) with check (public.has_permission('participants.manage'));
grant select, insert, update on public.checkpoints to authenticated;

create or replace function public.checkin_board()
returns table (key text, label text, done bigint, expected bigint)
language sql stable security definer set search_path = '' as $$
  with people as (
    select p.id, p.team_id from public.participants p join public.participant_teams t on t.id=p.team_id
    where not t.is_test and t.status<>'withdrawn' and (t.status='confirmed' or t.fee_status in ('paid','waived'))
  )
  select c.key, c.label,
    coalesce((select sum(s.qty) from public.participant_scans s join people on people.id=s.participant_id where s.checkpoint=c.key),0)::bigint,
    (case when c.per_team then (select count(distinct team_id) from people) else (select count(*) from people) end * c.max_per_person)::bigint
  from public.checkpoints c
  where c.is_active and public.has_permission('checkin.manage')
  order by c.sort, c.label;
$$;

create or replace function public.scan_pass(p_code text, p_checkpoint text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare r record; c record; used int; mine int; v_at timestamptz;
begin
  if not public.has_permission('checkin.manage') then raise exception 'not allowed'; end if;
  select * into c from public.checkpoints where key=p_checkpoint and is_active;
  if not found then raise exception 'bad checkpoint'; end if;
  select p.id, p.team_id, p.full_name, t.name team, t.status, t.fee_status into r
    from public.participants p join public.participant_teams t on t.id=p.team_id
    where p.pass_code=upper(btrim(p_code)) or p.email=lower(btrim(p_code));
  if not found then return jsonb_build_object('result','not_found'); end if;
  if r.status='withdrawn' or not (r.status='confirmed' or r.fee_status in ('paid','waived')) then
    return jsonb_build_object('result','not_confirmed','name',r.full_name,'team',r.team);
  end if;

  perform pg_advisory_xact_lock(hashtext(r.team_id::text || p_checkpoint)); -- two scanners at once cannot both slip under the limit
  if c.per_team then
    select coalesce(sum(s.qty),0) into used from public.participant_scans s join public.participants p on p.id=s.participant_id
      where p.team_id=r.team_id and s.checkpoint=p_checkpoint;
  else
    select coalesce(sum(qty),0) into used from public.participant_scans where participant_id=r.id and checkpoint=p_checkpoint;
  end if;
  if used >= c.max_per_person then
    return jsonb_build_object('result','limit','name',r.full_name,'team',r.team,'used',used,'max',c.max_per_person,'per_team',c.per_team);
  end if;
  insert into public.participant_scans (participant_id, checkpoint, scanned_by) values (r.id, p_checkpoint, coalesce(auth.jwt()->>'email','?'))
    on conflict (participant_id, checkpoint) do update set qty = public.participant_scans.qty + 1, scanned_by = excluded.scanned_by, scanned_at = now()
    returning scanned_at into v_at;
  return jsonb_build_object('result','ok','name',r.full_name,'team',r.team,'used',used+1,'max',c.max_per_person,'per_team',c.per_team);
end $$;
