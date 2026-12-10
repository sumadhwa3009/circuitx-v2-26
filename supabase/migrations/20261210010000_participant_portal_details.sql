-- Participant portal contact and identity corrections. Safe to run more than once.
-- Existing imports do not contain USNs, so the column remains nullable until each team supplies it in the portal.
alter table public.participants add column if not exists usn text
  check (usn is null or (char_length(usn) between 2 and 30 and usn ~ '^[A-Z0-9/-]+$'));

-- A participant can only correct mobile, institution and USN values for their own team.
create or replace function public.guard_participant_portal_update() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  -- SQL Editor and service-role maintenance are intentionally unrestricted.
  if auth.uid() is not null and not public.has_permission('participants.manage') then
    if exists (select 1 from public.fee_payments where team_id = old.team_id) then
      raise exception 'team details cannot be changed after payment submission';
    end if;
    new.id := old.id; new.team_id := old.team_id; new.full_name := old.full_name;
    new.email := old.email; new.is_leader := old.is_leader; new.ieee_member := old.ieee_member;
    new.user_id := old.user_id; new.checked_in_at := old.checked_in_at; new.created_at := old.created_at;
  end if;
  return new;
end $$;

drop trigger if exists trg_participant_portal_update_guard on public.participants;
create trigger trg_participant_portal_update_guard before update on public.participants
for each row execute function public.guard_participant_portal_update();

drop policy if exists pp_member_update on public.participants;
create policy pp_member_update on public.participants for update to authenticated
  using (team_id = public.my_team_id()) with check (team_id = public.my_team_id());

grant update (phone, college, usn) on public.participants to authenticated;
