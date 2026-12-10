-- Restores first-time participant login linking while retaining the portal edit guard.
-- Run after 20261210010000_participant_portal_details.sql. Safe to run more than once.

-- This is the only trusted path that may associate an Auth account with an imported participant.
-- It matches the verified JWT email, never accepts a participant ID from the browser, and only
-- claims rows which are not already linked to another account.
create or replace function public.link_my_participant() returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_id uuid;
begin
  if auth.uid() is null then return null; end if;

  select id into v_id from public.participants where user_id = auth.uid() limit 1;
  if v_id is not null then return v_id; end if;

  -- The update guard recognises this transaction-local marker. It cannot be supplied by the browser.
  perform set_config('app.participant_linking', 'true', true);
  update public.participants set user_id = auth.uid()
   where email = lower(coalesce(auth.jwt()->>'email', ''))
     and user_id is null
  returning id into v_id;
  return v_id;
end $$;

create or replace function public.guard_participant_portal_update() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  -- SQL Editor and service-role maintenance are intentionally unrestricted.
  if auth.uid() is not null and not public.has_permission('participants.manage') then
    -- Only link_my_participant() can set the account link on an otherwise untouched row.
    if current_setting('app.participant_linking', true) = 'true' then
      new.id := old.id; new.team_id := old.team_id; new.full_name := old.full_name;
      new.email := old.email; new.phone := old.phone; new.college := old.college; new.usn := old.usn;
      new.is_leader := old.is_leader; new.ieee_member := old.ieee_member;
      new.checked_in_at := old.checked_in_at; new.created_at := old.created_at;
      return new;
    end if;

    if exists (select 1 from public.fee_payments where team_id = old.team_id) then
      raise exception 'team details cannot be changed after payment submission';
    end if;
    new.id := old.id; new.team_id := old.team_id; new.full_name := old.full_name;
    new.email := old.email; new.is_leader := old.is_leader; new.ieee_member := old.ieee_member;
    new.user_id := old.user_id; new.checked_in_at := old.checked_in_at; new.created_at := old.created_at;
  end if;
  return new;
end $$;

revoke execute on function public.link_my_participant() from public, anon;
grant execute on function public.link_my_participant() to authenticated;
