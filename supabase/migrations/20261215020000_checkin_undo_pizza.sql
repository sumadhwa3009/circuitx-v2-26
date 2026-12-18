-- Undo last scan, and a starter team-pool item. Run after 20261215010000. Safe to run again.
insert into public.checkpoints (key, label, sort, max_per_person, per_team) values ('pizza','Pizza (team pool)',6,2,true)
on conflict (key) do nothing;

create or replace function public.undo_scan(p_code text, p_checkpoint text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare r record; c record; s record; used int;
begin
  if not public.has_permission('checkin.manage') then raise exception 'not allowed'; end if;
  select * into c from public.checkpoints where key=p_checkpoint and is_active;
  if not found then raise exception 'bad checkpoint'; end if;
  select p.id, p.team_id, p.full_name, t.name team into r
    from public.participants p join public.participant_teams t on t.id=p.team_id
    where p.pass_code=upper(btrim(p_code)) or p.email=lower(btrim(p_code));
  if not found then return jsonb_build_object('result','not_found'); end if;

  perform pg_advisory_xact_lock(hashtext(r.team_id::text || p_checkpoint));
  if c.per_team then
    select ps.participant_id, ps.qty into s from public.participant_scans ps join public.participants p on p.id=ps.participant_id
      where p.team_id=r.team_id and ps.checkpoint=p_checkpoint order by ps.scanned_at desc limit 1;
  else
    select participant_id, qty into s from public.participant_scans where participant_id=r.id and checkpoint=p_checkpoint;
  end if;
  if not found then return jsonb_build_object('result','nothing','name',r.full_name,'team',r.team); end if;

  if s.qty > 1 then update public.participant_scans set qty = qty - 1 where participant_id=s.participant_id and checkpoint=p_checkpoint;
  else delete from public.participant_scans where participant_id=s.participant_id and checkpoint=p_checkpoint; end if;

  if c.per_team then
    select coalesce(sum(ps.qty),0) into used from public.participant_scans ps join public.participants p on p.id=ps.participant_id
      where p.team_id=r.team_id and ps.checkpoint=p_checkpoint;
  else
    select coalesce(sum(qty),0) into used from public.participant_scans where participant_id=r.id and checkpoint=p_checkpoint;
  end if;
  insert into public.audit_log (actor_email, action, entity, entity_id, details)
    values (coalesce(auth.jwt()->>'email','?'), 'checkin.undo', 'participant_scans', r.id::text, jsonb_build_object('item',p_checkpoint));
  return jsonb_build_object('result','undone','name',r.full_name,'team',r.team,'used',used,'max',c.max_per_person,'per_team',c.per_team);
end $$;
revoke execute on function public.undo_scan(text,text) from public, anon;
grant execute on function public.undo_scan(text,text) to authenticated;
