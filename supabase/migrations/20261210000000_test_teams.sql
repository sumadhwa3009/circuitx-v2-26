-- Test teams: let admins try the portal and fee form without touching the public site. Safe to run more than once.
alter table public.participant_teams add column if not exists is_test boolean not null default false;

-- the public shortlist never includes test teams
create or replace function public.get_public_shortlist()
returns table (team_name text, theme text, bucket text, waitlist_rank int, leader_name text)
language sql stable security definer set search_path = '' as $$
  select t.name, t.theme,
         case when t.status = 'waitlisted' then 'waitlist' else 'shortlist' end,
         t.waitlist_rank,
         (select p.full_name from public.participants p where p.team_id = t.id and p.is_leader limit 1)
  from public.participant_teams t
  join public.shortlist_settings s on s.key = 'shortlist'
  where s.is_published
    and not t.is_test
    and t.status in ('shortlisted', 'confirmed', 'waitlisted')
    and (t.status <> 'waitlisted' or s.show_waitlist)
  order by t.theme, t.name;
$$;
revoke execute on function public.get_public_shortlist() from public;
grant execute on function public.get_public_shortlist() to anon, authenticated;

-- a test team may submit a payment even while the fee form is closed to everyone else
drop policy if exists fp_member_insert on public.fee_payments;
create policy fp_member_insert on public.fee_payments for insert to authenticated
  with check (
    submitted_by = auth.uid()
    and team_id = public.my_team_id()
    and status = 'pending' and reviewed_by is null and review_note is null
    and exists (select 1 from public.participant_teams t
                where t.id = team_id and t.status = 'shortlisted' and (t.is_test or public.payments_are_open()))
  );

drop policy if exists receipts_insert_team on storage.objects;
create policy receipts_insert_team on storage.objects for insert to authenticated
  with check (
    bucket_id = 'payment-receipts'
    and (storage.foldername(name))[1] = public.my_team_id()::text
    and (public.payments_are_open()
         or exists (select 1 from public.participant_teams t where t.id = public.my_team_id() and t.is_test))
  );
