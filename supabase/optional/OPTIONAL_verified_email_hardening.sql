-- OPTIONAL, defence in depth. Run LAST, and only after the pre-check below returns 0.
-- It makes admin rights and participant matching require a CONFIRMED email on the Supabase account.
--
-- PRE-CHECK: must return 0, otherwise those admins would be locked out.
--   select count(*) from public.admins a join auth.users u on lower(u.email) = a.email where u.email_confirmed_at is null;

create or replace function public.is_admin() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.admins a
                 where a.email = lower(coalesce(auth.jwt()->>'email',''))
                   and exists (select 1 from auth.users u where u.id = auth.uid() and u.email_confirmed_at is not null));
$$;

create or replace function public.is_super_admin() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.admins a
                 where a.email = lower(coalesce(auth.jwt()->>'email','')) and a.role = 'super_admin'
                   and exists (select 1 from auth.users u where u.id = auth.uid() and u.email_confirmed_at is not null));
$$;

create or replace function public.has_permission(p text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.admins a
                 where a.email = lower(coalesce(auth.jwt()->>'email',''))
                   and (a.role = 'super_admin' or p = any(a.permissions))
                   and exists (select 1 from auth.users u where u.id = auth.uid() and u.email_confirmed_at is not null));
$$;

create or replace function public.link_my_participant() returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_id uuid;
begin
  if auth.uid() is null then return null; end if;
  if not exists (select 1 from auth.users u where u.id = auth.uid() and u.email_confirmed_at is not null) then return null; end if;

  select id into v_id from public.participants where user_id = auth.uid() limit 1;
  if v_id is not null then return v_id; end if;

  perform set_config('app.participant_linking', 'true', true);
  update public.participants set user_id = auth.uid()
   where email = lower(coalesce(auth.jwt()->>'email', '')) and user_id is null
  returning id into v_id;
  return v_id;
end $$;

-- ROLLBACK: re-run the original definitions of is_admin, is_super_admin and has_permission from 20261121000000_init.sql,
-- and link_my_participant from 20261210020000_fix_participant_login_linking.sql.
