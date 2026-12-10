-- Participant portal + Round 2 fee payments. Safe to run more than once.

-- ───────────── settings the admin controls ─────────────
create table if not exists public.payment_settings (
  key text primary key default 'fee_payment',
  is_open boolean not null default false,                -- the fee form accepts submissions only while open
  closes_at timestamptz,
  closed_message text not null default 'The Round 2 fee form is not accepting payments right now.' check (char_length(closed_message) <= 300),
  standard_amount int not null default 1000 check (standard_amount between 1 and 5000),
  concession_amount int not null default 750 check (concession_amount between 1 and 5000),
  updated_by text,
  updated_at timestamptz not null default now()
);
insert into public.payment_settings (key, closes_at) values ('fee_payment', '2026-12-14T23:59:00+05:30') on conflict (key) do nothing;

drop trigger if exists trg_payment_settings_touch on public.payment_settings;
create trigger trg_payment_settings_touch before update on public.payment_settings
for each row execute function public.touch_updated_at();

alter table public.payment_settings enable row level security;
drop policy if exists ps_public_select on public.payment_settings;
drop policy if exists ps_admin_update on public.payment_settings;
create policy ps_public_select on public.payment_settings for select to anon, authenticated using (true);
create policy ps_admin_update on public.payment_settings for update to authenticated
  using (public.has_permission('participants.manage')) with check (public.has_permission('participants.manage'));
grant select on public.payment_settings to anon;
grant select, update on public.payment_settings to authenticated;

-- a team that paid the concession rate but did not qualify owes the difference
alter table public.participant_teams add column if not exists fee_due int check (fee_due between 1 and 5000);

-- ───────────── helpers ─────────────
create or replace function public.payments_are_open() returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((select s.is_open and (s.closes_at is null or s.closes_at > now())
                   from public.payment_settings s where s.key = 'fee_payment'), false);
$$;

-- the team of the signed-in participant (security definer avoids RLS recursion)
create or replace function public.my_team_id() returns uuid
language sql stable security definer set search_path = '' as $$
  select p.team_id from public.participants p where p.user_id = auth.uid() limit 1;
$$;

-- first sign-in: match the verified email to the imported participant and link the account
create or replace function public.link_my_participant() returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_id uuid;
begin
  if auth.uid() is null then return null; end if;
  update public.participants set user_id = auth.uid()
   where email = lower(coalesce(auth.jwt()->>'email', ''))
  returning id into v_id;
  if v_id is null then
    select id into v_id from public.participants where user_id = auth.uid();
  end if;
  return v_id;
end $$;

revoke execute on function public.payments_are_open(), public.my_team_id(), public.link_my_participant() from public, anon;
grant execute on function public.payments_are_open() to anon, authenticated;
grant execute on function public.my_team_id(), public.link_my_participant() to authenticated;

-- participants can read their own team and its members (nothing else)
drop policy if exists pt_member_select on public.participant_teams;
create policy pt_member_select on public.participant_teams for select to authenticated using (id = public.my_team_id());
drop policy if exists pp_member_select on public.participants;
create policy pp_member_select on public.participants for select to authenticated using (team_id = public.my_team_id());

-- ───────────── payments ─────────────
create table if not exists public.fee_payments (
  id uuid primary key default gen_random_uuid(),
  team_id uuid not null references public.participant_teams(id) on delete cascade,
  submitted_by uuid references auth.users(id) on delete set null,
  submitted_by_email text not null,
  concession boolean not null default false,
  ieee_member_id text check (ieee_member_id ~ '^[0-9]{6,10}$'),
  ieee_participant_id uuid references public.participants(id) on delete set null, -- whose membership ID it is
  amount int not null check (amount > 0),
  txn_id text not null check (char_length(txn_id) between 6 and 40),
  receipt_path text not null,
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  review_note text check (char_length(review_note) <= 300),
  reviewed_by text,
  reviewed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (not concession or ieee_member_id is not null)
);

create unique index if not exists fee_one_active_per_team on public.fee_payments (team_id) where status in ('pending', 'approved');
create unique index if not exists fee_txn_unique on public.fee_payments (lower(txn_id)) where status <> 'rejected';
create index if not exists fee_team_idx on public.fee_payments (team_id);

drop trigger if exists trg_fee_payments_touch on public.fee_payments;
create trigger trg_fee_payments_touch before update on public.fee_payments
for each row execute function public.touch_updated_at();

-- The amount is decided here, never by the browser: balance due if any, else concession or standard rate.
create or replace function public.fee_payments_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
declare s record; due int;
begin
  if public.has_permission('participants.manage') then return new; end if;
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

drop trigger if exists trg_fee_payments_guard on public.fee_payments;
create trigger trg_fee_payments_guard before insert on public.fee_payments
for each row execute function public.fee_payments_guard();

alter table public.fee_payments enable row level security;
drop policy if exists fp_admin on public.fee_payments;
drop policy if exists fp_member_select on public.fee_payments;
drop policy if exists fp_member_insert on public.fee_payments;

create policy fp_admin on public.fee_payments for all to authenticated
  using (public.has_permission('participants.manage')) with check (public.has_permission('participants.manage'));
create policy fp_member_select on public.fee_payments for select to authenticated
  using (team_id = public.my_team_id());
create policy fp_member_insert on public.fee_payments for insert to authenticated
  with check (
    submitted_by = auth.uid()
    and team_id = public.my_team_id()
    and status = 'pending' and reviewed_by is null and review_note is null
    and public.payments_are_open()
    and exists (select 1 from public.participant_teams t where t.id = team_id and t.status = 'shortlisted')
  );

grant select, insert, update, delete on public.fee_payments to authenticated;

-- ───────────── receipt images (private) ─────────────
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('payment-receipts', 'payment-receipts', false, 5242880, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do nothing;

drop policy if exists receipts_insert_team on storage.objects;
drop policy if exists receipts_select on storage.objects;
drop policy if exists receipts_delete_admin on storage.objects;
create policy receipts_insert_team on storage.objects for insert to authenticated
  with check (bucket_id = 'payment-receipts' and (storage.foldername(name))[1] = public.my_team_id()::text and public.payments_are_open());
create policy receipts_select on storage.objects for select to authenticated
  using (bucket_id = 'payment-receipts' and ((storage.foldername(name))[1] = public.my_team_id()::text or public.has_permission('participants.manage')));
create policy receipts_delete_admin on storage.objects for delete to authenticated
  using (bucket_id = 'payment-receipts' and public.has_permission('participants.manage'));
