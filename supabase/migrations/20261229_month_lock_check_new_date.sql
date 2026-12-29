-- Month lock: check the new date too (2026-12-29).
--
-- Problem: on UPDATE, check_month_not_locked() looked only at the old date.
-- A row from an open month could be edited to a date inside a locked month,
-- which changed a period both partners had already closed.
--
-- Fix: an UPDATE is refused when either the old or the new month is locked.
-- INSERT and DELETE behave as before. Function and trigger were never exported
-- to git, so their full definitions are kept here (the trigger is unchanged).

create or replace function public.check_month_not_locked()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if TG_OP in ('UPDATE', 'DELETE') and exists (
    select 1 from public.locked_months
    where org_id = old.org_id and year_month = to_char(old.date, 'YYYY-MM')
  ) then
    raise exception 'This month is locked and can no longer be modified.';
  end if;

  if TG_OP in ('INSERT', 'UPDATE') and exists (
    select 1 from public.locked_months
    where org_id = new.org_id and year_month = to_char(new.date, 'YYYY-MM')
  ) then
    raise exception 'This month is locked and can no longer be modified.';
  end if;

  return coalesce(new, old);
end;
$$;

revoke all on function public.check_month_not_locked() from public, anon, authenticated;

create or replace trigger trg_check_month_locked
  before insert or delete or update on public.transactions
  for each row execute function public.check_month_not_locked();
