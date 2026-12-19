-- Only super admins can edit check-in items and limits. Run after the earlier check-in migrations. Safe to run again.
drop policy if exists cp_admin on public.checkpoints;
create policy cp_admin on public.checkpoints for all to authenticated
  using (public.is_super_admin()) with check (public.is_super_admin());
