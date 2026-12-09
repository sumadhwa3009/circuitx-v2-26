-- The public shortlist now shows: team name, team leader's name, theme and status. No college.
-- (The return columns change, so the old function is dropped first.) Safe to run more than once.
drop function if exists public.get_public_shortlist();

create function public.get_public_shortlist()
returns table (team_name text, theme text, bucket text, waitlist_rank int, leader_name text)
language sql stable security definer set search_path = '' as $$
  select t.name, t.theme,
         case when t.status = 'waitlisted' then 'waitlist' else 'shortlist' end,
         t.waitlist_rank,
         (select p.full_name from public.participants p where p.team_id = t.id and p.is_leader limit 1)
  from public.participant_teams t
  join public.shortlist_settings s on s.key = 'shortlist'
  where s.is_published
    and t.status in ('shortlisted', 'confirmed', 'waitlisted')
    and (t.status <> 'waitlisted' or s.show_waitlist)
  order by t.theme, t.name;
$$;

revoke execute on function public.get_public_shortlist() from public;
grant execute on function public.get_public_shortlist() to anon, authenticated;
