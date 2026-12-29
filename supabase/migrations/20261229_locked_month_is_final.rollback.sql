-- Rollback of 20261229_locked_month_is_final.sql: the policies as they were
-- live on 2026-12-29. The owner can unlock any past month through the API again.

drop policy if exists locked_months_insert on public.locked_months;
create policy locked_months_insert on public.locked_months
  for insert with check (public.is_org_owner(org_id) and locked_by = auth.uid());

drop policy if exists locked_months_delete on public.locked_months;
create policy locked_months_delete on public.locked_months
  for delete using (public.is_org_owner(org_id));
