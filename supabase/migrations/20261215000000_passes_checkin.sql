-- Event-day passes and check-ins. Safe to run more than once.
alter table public.participants add column if not exists pass_code text not null
  default upper(substr(replace(gen_random_uuid()::text,'-',''),1,12));
create unique index if not exists participants_pass_code on public.participants (pass_code);

create table if not exists public.checkpoints (
  key text primary key, label text not null, sort int not null default 0, is_active boolean not null default true
);
insert into public.checkpoints (key,label,sort) values
  ('entry','Entry check-in',1),('kit','Kit',2),('dinner','Dinner',3),('snack','Midnight snack',4),('breakfast','Breakfast',5)
on conflict (key) do nothing;

create table if not exists public.participant_scans (
  participant_id uuid not null references public.participants(id) on delete cascade,
  checkpoint text not null references public.checkpoints(key),
  scanned_by text not null,
  scanned_at timestamptz not null default now(),
  primary key (participant_id, checkpoint)   -- one of each per person, even with two scanners at once
);
-- No policies on purpose: these are reachable only through the functions below.
alter table public.checkpoints enable row level security;
alter table public.participant_scans enable row level security;

create or replace function public.checkin_board()
returns table (key text, label text, done bigint, expected bigint)
language sql stable security definer set search_path = '' as $$
  select c.key, c.label,
    (select count(*) from public.participant_scans s join public.participants p on p.id=s.participant_id
       join public.participant_teams t on t.id=p.team_id where s.checkpoint=c.key and not t.is_test),
    (select count(*) from public.participants p join public.participant_teams t on t.id=p.team_id
       where not t.is_test and t.status<>'withdrawn' and (t.status='confirmed' or t.fee_status in ('paid','waived')))
  from public.checkpoints c
  where c.is_active and public.has_permission('checkin.manage')
  order by c.sort;
$$;

-- p_code: the pass code from the QR, or the person's email typed by hand.
create or replace function public.scan_pass(p_code text, p_checkpoint text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare r record; v_at timestamptz; v_result text := 'ok';
begin
  if not public.has_permission('checkin.manage') then raise exception 'not allowed'; end if;
  if not exists (select 1 from public.checkpoints where key=p_checkpoint and is_active) then raise exception 'bad checkpoint'; end if;
  select p.id, p.full_name, t.name team, t.status, t.fee_status into r
    from public.participants p join public.participant_teams t on t.id=p.team_id
    where p.pass_code=upper(btrim(p_code)) or p.email=lower(btrim(p_code));
  if not found then return jsonb_build_object('result','not_found'); end if;
  if r.status='withdrawn' or not (r.status='confirmed' or r.fee_status in ('paid','waived')) then
    return jsonb_build_object('result','not_confirmed','name',r.full_name,'team',r.team);
  end if;
  insert into public.participant_scans values (r.id,p_checkpoint,coalesce(auth.jwt()->>'email','?'))
    on conflict do nothing returning scanned_at into v_at;
  if v_at is null then
    v_result := 'duplicate';
    select scanned_at into v_at from public.participant_scans where participant_id=r.id and checkpoint=p_checkpoint;
  end if;
  return jsonb_build_object('result',v_result,'name',r.full_name,'team',r.team,'at',v_at);
end $$;

revoke execute on function public.checkin_board(), public.scan_pass(text,text) from public, anon;
grant execute on function public.checkin_board(), public.scan_pass(text,text) to authenticated;
