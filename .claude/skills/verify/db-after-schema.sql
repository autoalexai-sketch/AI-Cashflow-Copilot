-- The live month-lock trigger is not in the repo. The approval migration
-- pauses it by name, so a stand-in that does nothing is enough here.
create function public.noop_month_lock() returns trigger language plpgsql as
  $$ begin return new; end $$;
create trigger trg_check_month_locked before insert or update on public.transactions
  for each row execute function public.noop_month_lock();

-- The first schema file leaves search_path open on the RLS helpers, but the
-- later functions call them with an empty one. The live fix is one of the
-- migrations applied without a file, so it is repeated here.
alter function public.is_org_member(uuid) set search_path = public;
alter function public.is_org_owner(uuid) set search_path = public;
