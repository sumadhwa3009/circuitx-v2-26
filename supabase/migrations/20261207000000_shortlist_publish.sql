-- Public shortlist page: publish switch, waitlist order, and a safe read function. Safe to run more than once.

alter table public.participant_teams
  add column if not exists waitlist_rank int check (waitlist_rank between 1 and 99);

create table if not exists public.shortlist_settings (
  key text primary key default 'shortlist',
  is_published boolean not null default false,
  show_waitlist boolean not null default true,
  message text check (char_length(message) <= 300),
  published_at timestamptz,
  updated_by text,
  updated_at timestamptz not null default now()
);

drop trigger if exists trg_shortlist_settings_touch on public.shortlist_settings;
create trigger trg_shortlist_settings_touch before update on public.shortlist_settings
for each row execute function public.touch_updated_at();

alter table public.shortlist_settings enable row level security;

drop policy if exists ss_public_select on public.shortlist_settings;
drop policy if exists ss_admin_insert on public.shortlist_settings;
drop policy if exists ss_admin_update on public.shortlist_settings;
create policy ss_public_select on public.shortlist_settings for select to anon, authenticated using (true);
create policy ss_admin_insert on public.shortlist_settings for insert to authenticated
  with check (public.has_permission('participants.manage'));
create policy ss_admin_update on public.shortlist_settings for update to authenticated
  using (public.has_permission('participants.manage')) with check (public.has_permission('participants.manage'));

grant select on public.shortlist_settings to anon;
grant select, insert, update on public.shortlist_settings to authenticated;

insert into public.shortlist_settings (key) values ('shortlist') on conflict (key) do nothing;

-- The ONLY way visitors can read team data: team name, theme, college(s) and waitlist position.
-- Nothing comes back until an admin publishes. No names, emails or phone numbers ever leave through it.
create or replace function public.get_public_shortlist()
returns table (team_name text, theme text, bucket text, waitlist_rank int, colleges text[])
language sql stable security definer set search_path = '' as $$
  select t.name, t.theme,
         case when t.status = 'waitlisted' then 'waitlist' else 'shortlist' end,
         t.waitlist_rank,
         coalesce((select array_agg(distinct p.college order by p.college)
                   from public.participants p
                   where p.team_id = t.id and p.college is not null), '{}')
  from public.participant_teams t
  join public.shortlist_settings s on s.key = 'shortlist'
  where s.is_published
    and t.status in ('shortlisted', 'confirmed', 'waitlisted')
    and (t.status <> 'waitlisted' or s.show_waitlist)
  order by t.theme, t.name;
$$;

revoke execute on function public.get_public_shortlist() from public;
grant execute on function public.get_public_shortlist() to anon, authenticated;
