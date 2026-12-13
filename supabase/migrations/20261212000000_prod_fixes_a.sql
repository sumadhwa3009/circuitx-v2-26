-- PROD FIXES, STEP A (additive). Run BEFORE deploying the new code. Safe to run more than once.
-- Take a backup first (Supabase > Database > Backups, or export the tables).

-- ───────────── 1. admin-only team notes (they used to sit in a column participants could read) ─────────────
create table if not exists public.participant_team_notes (
  team_id uuid primary key references public.participant_teams(id) on delete cascade,
  notes text not null check (char_length(notes) between 1 and 1000),
  updated_by text,
  updated_at timestamptz not null default now()
);

drop trigger if exists trg_participant_team_notes_touch on public.participant_team_notes;
create trigger trg_participant_team_notes_touch before update on public.participant_team_notes
for each row execute function public.touch_updated_at();

alter table public.participant_team_notes enable row level security;
drop policy if exists ptn_admin on public.participant_team_notes;
create policy ptn_admin on public.participant_team_notes for all to authenticated
  using (public.has_permission('participants.manage')) with check (public.has_permission('participants.manage'));
grant select, insert, update, delete on public.participant_team_notes to authenticated;

insert into public.participant_team_notes (team_id, notes)
select id, btrim(notes) from public.participant_teams where notes is not null and btrim(notes) <> ''
on conflict (team_id) do nothing;

-- ───────────── 2. participant edits: allow-list guard, lock only after approval, remember who edited ─────────────
alter table public.participants add column if not exists details_updated_at timestamptz;

create or replace function public.guard_participant_portal_update() returns trigger
language plpgsql security definer set search_path = '' as $$
declare r public.participants%rowtype;
begin
  -- SQL Editor, service role and admins with participants.manage are unrestricted.
  if auth.uid() is not null and not public.has_permission('participants.manage') then
    r := old;
    -- first sign-in: only link_my_participant() may set the account link
    if current_setting('app.participant_linking', true) = 'true' then
      r.user_id := new.user_id;
      r.updated_at := new.updated_at;
      return r;
    end if;
    if exists (select 1 from public.fee_payments where team_id = old.team_id and status = 'approved') then
      raise exception 'team details cannot be changed after the payment is approved';
    end if;
    -- allow-list: only these three columns can ever be changed by a participant
    r.phone := new.phone;
    r.college := new.college;
    r.usn := new.usn;
    r.details_updated_at := now();
    r.updated_at := new.updated_at;
    return r;
  end if;
  return new;
end $$;

-- one atomic save for the whole team (used by the portal)
create or replace function public.update_team_details(payload jsonb) returns void
language plpgsql security invoker set search_path = '' as $$
declare m jsonb; v_team uuid := public.my_team_id();
begin
  if v_team is null then raise exception 'not allowed'; end if;
  if jsonb_typeof(payload) <> 'array' then raise exception 'payload must be an array'; end if;
  for m in select * from jsonb_array_elements(payload) loop
    update public.participants
       set phone = m->>'phone', usn = nullif(m->>'usn', ''), college = nullif(m->>'college', '')
     where id = (m->>'id')::uuid and team_id = v_team;
  end loop;
  if exists (select 1 from public.participants where team_id = v_team and usn is not null group by usn having count(*) > 1) then
    raise exception 'duplicate usn';
  end if;
end $$;
revoke execute on function public.update_team_details(jsonb) from public, anon;
grant execute on function public.update_team_details(jsonb) to authenticated;

-- ───────────── 3. re-importing a CSV must not undo what participants corrected ─────────────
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
      insert into public.participants as pp (team_id, full_name, email, phone, college, is_leader)
      values (v_team, m->>'full_name', m->>'email', m->>'phone', nullif(m->>'college', ''), coalesce((m->>'is_leader')::boolean, false))
      on conflict (email) do update
        set team_id = excluded.team_id, full_name = excluded.full_name, is_leader = excluded.is_leader,
            phone = case when pp.details_updated_at is null then excluded.phone else pp.phone end,
            college = case when pp.details_updated_at is null then excluded.college else pp.college end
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

-- ───────────── 4. payments: USN required, atomic review, no admin email exposed ─────────────
create or replace function public.fee_payments_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
declare s record; due int;
begin
  if public.has_permission('participants.manage') then return new; end if;
  if exists (select 1 from public.participants p where p.team_id = new.team_id and p.usn is null) then
    raise exception 'every team member needs a USN';
  end if;
  select standard_amount, concession_amount into s from public.payment_settings where key = 'fee_payment';
  select fee_due into due from public.participant_teams where id = new.team_id;
  if due is not null then
    new.concession := false; new.ieee_member_id := null; new.ieee_participant_id := null; new.amount := due;
  elsif new.concession then
    if not exists (select 1 from public.participants p where p.id = new.ieee_participant_id and p.team_id = new.team_id) then
      raise exception 'the membership holder must be a member of the team';
    end if;
    new.amount := s.concession_amount;
  else
    new.ieee_member_id := null; new.ieee_participant_id := null; new.amount := s.standard_amount;
  end if;
  return new;
end $$;

-- the portal reads its team's payments through this function, which leaves out admin-only columns (reviewed_by ...)
create or replace function public.my_payments()
returns table (id uuid, amount int, concession boolean, ieee_member_id text, ieee_participant_id uuid,
               txn_id text, receipt_path text, status text, review_note text, created_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select f.id, f.amount, f.concession, f.ieee_member_id, f.ieee_participant_id, f.txn_id, f.receipt_path, f.status, f.review_note, f.created_at
  from public.fee_payments f
  where f.team_id = public.my_team_id()
  order by f.created_at desc;
$$;
revoke execute on function public.my_payments() from public, anon;
grant execute on function public.my_payments() to authenticated;

-- is this transaction ID already used? (checked before a receipt is uploaded, so no orphan files)
create or replace function public.txn_in_use(p_txn text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.fee_payments where lower(txn_id) = lower(btrim(p_txn)) and status <> 'rejected');
$$;
revoke execute on function public.txn_in_use(text) from public, anon;
grant execute on function public.txn_in_use(text) to authenticated;

-- approve / reject / reopen in ONE transaction: either everything changes or nothing does
create or replace function public.review_payment(p_id uuid, p_action text, p_reason text default null, p_due int default null)
returns void
language plpgsql security invoker set search_path = '' as $$
declare pay public.fee_payments%rowtype; v_me text := coalesce(auth.jwt()->>'email', 'unknown'); v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
begin
  if not public.has_permission('participants.manage') then raise exception 'not allowed'; end if;
  select * into pay from public.fee_payments where id = p_id for update;
  if not found then raise exception 'pay_missing'; end if;

  if p_action = 'approve' then
    if pay.status <> 'pending' then raise exception 'pay_state'; end if;
    update public.fee_payments set status = 'approved', review_note = null, reviewed_by = v_me, reviewed_at = now() where id = p_id;
    update public.participant_teams set fee_status = 'paid', fee_due = null where id = pay.team_id;
    update public.participant_teams set status = 'confirmed' where id = pay.team_id and status = 'shortlisted';
    if pay.concession and pay.ieee_participant_id is not null then
      update public.participants set ieee_member = true where id = pay.ieee_participant_id;
    end if;

  elsif p_action = 'reject' then
    if pay.status <> 'pending' then raise exception 'pay_state'; end if;
    if v_reason is null or char_length(v_reason) < 3 or char_length(v_reason) > 300 then raise exception 'pay_reason'; end if;
    if p_due is not null and (p_due < 1 or p_due > 5000) then raise exception 'pay_due'; end if;
    update public.fee_payments set status = 'rejected', review_note = v_reason, reviewed_by = v_me, reviewed_at = now() where id = p_id;
    update public.participant_teams set fee_due = p_due, fee_status = 'pending' where id = pay.team_id;

  elsif p_action = 'reopen' then
    if pay.status = 'pending' then raise exception 'pay_state'; end if;
    update public.fee_payments set status = 'pending', review_note = null, reviewed_by = null, reviewed_at = null where id = p_id;
    if pay.status = 'approved' then
      update public.participant_teams set fee_status = 'pending' where id = pay.team_id;
      update public.participant_teams set status = 'shortlisted' where id = pay.team_id and status = 'confirmed';
      if pay.ieee_participant_id is not null then update public.participants set ieee_member = null where id = pay.ieee_participant_id; end if;
    else
      update public.participant_teams set fee_due = null where id = pay.team_id;
    end if;

  else
    raise exception 'bad action';
  end if;

  insert into public.audit_log (actor_email, action, entity, entity_id, details)
  values (v_me, 'payments.' || p_action, 'fee_payments', p_id::text, jsonb_build_object('reason', v_reason, 'due', p_due));
end $$;
revoke execute on function public.review_payment(uuid, text, text, int) from public, anon;
grant execute on function public.review_payment(uuid, text, text, int) to authenticated;
