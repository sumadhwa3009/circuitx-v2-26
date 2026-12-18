-- A signed-in participant reads only their own pass code. Run after the earlier check-in migrations.
create or replace function public.my_pass() returns text
language sql stable security definer set search_path = '' as $$
  select pass_code from public.participants where user_id = auth.uid() limit 1;
$$;
revoke execute on function public.my_pass() from public, anon;
grant execute on function public.my_pass() to authenticated;
