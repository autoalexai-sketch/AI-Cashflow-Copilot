-- A closed month becomes final once it is over (2026-12-29).
--
-- Before: the owner could delete the lock of any month through the API, and
-- could lock any text as a month. Decision 2026-12-29: a past closed month is
-- never reopened; late expenses go into the current month as a correction.
--
-- Now: the owner can lock the current or the previous month, and can unlock
-- only the current one. Months follow Europe/Warsaw, like the app.
-- service_role bypasses RLS, so support can still repair a mistake by hand.

drop policy if exists locked_months_insert on public.locked_months;
create policy locked_months_insert on public.locked_months
  for insert with check (
    public.is_org_owner(org_id)
    and locked_by = auth.uid()
    and year_month in (
      to_char(now() at time zone 'Europe/Warsaw', 'YYYY-MM'),
      to_char((now() at time zone 'Europe/Warsaw') - interval '1 month', 'YYYY-MM')
    )
  );

drop policy if exists locked_months_delete on public.locked_months;
create policy locked_months_delete on public.locked_months
  for delete using (
    public.is_org_owner(org_id)
    and year_month = to_char(now() at time zone 'Europe/Warsaw', 'YYYY-MM')
  );
