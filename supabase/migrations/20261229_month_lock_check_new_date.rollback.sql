-- Rollback of 20261229_month_lock_check_new_date.sql: the function as it was
-- live on 2026-12-29. This reopens the gap (a row can be moved into a locked
-- month). The trigger itself did not change.

create or replace function public.check_month_not_locked()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  ym text;
begin
  if TG_OP = 'INSERT' then
    ym := to_char(new.date, 'YYYY-MM');
    if exists (select 1 from public.locked_months where org_id = new.org_id and year_month = ym) then
      raise exception 'This month is locked and can no longer be modified.';
    end if;
    return new;
  else
    ym := to_char(old.date, 'YYYY-MM');
    if exists (select 1 from public.locked_months where org_id = old.org_id and year_month = ym) then
      raise exception 'This month is locked and can no longer be modified.';
    end if;
    return coalesce(new, old);
  end if;
end;
$$;
