-- Approval-flow rules, checked as real client roles under RLS.
-- A = owner, B = member of the same org. C = owner of another org. S = solo.
\set QUIET on
insert into auth.users values
  ('00000000-0000-0000-0000-00000000000a'), ('00000000-0000-0000-0000-00000000000b'),
  ('00000000-0000-0000-0000-00000000000c'), ('00000000-0000-0000-0000-00000000000d');
insert into organizations (id, created_by) values
  ('10000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000a'),
  ('10000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-00000000000c'),
  ('10000000-0000-0000-0000-000000000003', '00000000-0000-0000-0000-00000000000d');
insert into memberships (org_id, user_id, role) values
  ('10000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000a', 'owner'),
  ('10000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000b', 'member'),
  ('10000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-00000000000c', 'owner'),
  ('10000000-0000-0000-0000-000000000003', '00000000-0000-0000-0000-00000000000d', 'owner');

create schema t;
create table t.results (n serial, ok boolean, name text);
grant usage on schema t to authenticated;

-- Run one statement as a signed-in user. Returns 'ok:<rows>' or the SQLSTATE.
create function t.as_user(who text, q text) returns text language plpgsql as $$
declare r int; res text;
begin
  perform set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000' || who, true);
  set local role authenticated;
  begin
    execute q;
    get diagnostics r = row_count;
    res := 'ok:' || r;
  exception when others then
    res := sqlstate;
  end;
  reset role;
  return res;
end $$;
create function t.expect(name text, got text, want text) returns void language sql as $$
  insert into t.results (ok, name)
  values (got is not distinct from want,
          name || case when got is not distinct from want then '' else format(' (got %s, want %s)', got, want) end)
$$;
create function t.tx(id int) returns uuid language sql immutable as
  $$ select ('20000000-0000-0000-0000-' || lpad(id::text, 12, '0'))::uuid $$;
create function t.approved(i int) returns text language sql as
  $$ select case when approved_at is null then 'no' else 'yes' end from public.transactions where id = t.tx(i) $$;
create function t.status(i int) returns text language sql as
  $$ select status from public.transactions where id = t.tx(i) $$;
create function t.call(who text, fn text, i int) returns text language sql as
  $$ select t.as_user(who, format('select public.%I(%L)', fn, t.tx(i))) $$;
-- Tries to insert the row as already approved: the guard must ignore that.
create function t.add(id int, who text, org int, st text default 'pending') returns text language sql as $$
  select t.as_user(who, format(
    'insert into transactions (id, org_id, created_by_user_id, amount, type, status, approved_at, approved_by)
     values (%L, %L, %L, 100, ''expense'', %L, now(), %L)',
    t.tx(id), '10000000-0000-0000-0000-00000000000' || org, '00000000-0000-0000-0000-00000000000' || who, st,
    '00000000-0000-0000-0000-00000000000' || who))
$$;

\o /dev/null

-- New entries
select t.expect('A adds an entry', t.add(1,'a',1), 'ok:1');
select t.expect('new entry waits for the partner, even if sent as approved', t.approved(1), 'no');
select t.expect('solo workspace approves by itself', t.add(9,'d',3), 'ok:1');
select t.expect('solo entry is approved', t.approved(9), 'yes');

-- Approve
select t.expect('A cannot approve own entry', t.call('a','approve_transaction',1), '42501');
select t.expect('outsider cannot approve', t.call('c','approve_transaction',1), 'P0002');
select t.expect('still not approved', t.approved(1), 'no');
select t.expect('A cannot write approved_at directly: call', t.as_user('a', format('update transactions set approved_at = now() where id = %L', t.tx(1))), 'ok:1');
select t.expect('A cannot write approved_at directly: result', t.approved(1), 'no');
select t.expect('A cannot hand the entry to B', t.as_user('a', format('update transactions set created_by_user_id = %L where id = %L', '00000000-0000-0000-0000-00000000000b', t.tx(1))), '42501');
select t.expect('B approves', t.call('b','approve_transaction',1), 'ok:1');
select t.expect('entry is approved', t.approved(1), 'yes');
select t.expect('approver recorded is B', (select right(approved_by::text,1) from transactions where id = t.tx(1)), 'b');
select t.expect('approval does not change the paid status', t.status(1), 'pending');

-- Paid keeps the approval, an edit clears it
select t.expect('A marks as paid', t.call('a','mark_transaction_paid',1), 'ok:1');
select t.expect('status is verified', t.status(1), 'verified');
select t.expect('paid keeps the approval', t.approved(1), 'yes');
select t.expect('A edits the amount', t.as_user('a', format('update transactions set amount = 999 where id = %L', t.tx(1))), 'ok:1');
select t.expect('edit clears the approval', t.approved(1), 'no');

-- Reject
select t.expect('A cannot reject own entry', t.call('a','reject_transaction',1), '42501');
select t.expect('outsider cannot reject', t.call('c','reject_transaction',1), 'P0002');
select t.expect('B rejects', t.call('b','reject_transaction',1), 'ok:1');
select t.expect('status is rejected', t.status(1), 'rejected');
select t.expect('second reject is an error, not a silent success', t.call('b','reject_transaction',1), 'P0001');
select t.expect('owner cannot restore a rejected entry', t.as_user('a', format('update transactions set status = ''verified'' where id = %L', t.tx(1))), '42501');
select t.call('b','approve_transaction',1);
select t.expect('rejected entry cannot be approved', t.approved(1), 'no');
select t.call('b','mark_transaction_paid',1);
select t.expect('rejected entry cannot be marked as paid', t.status(1), 'rejected');

-- The other direction, and an approved entry
select t.expect('B adds an entry', t.add(2,'b',1), 'ok:1');
select t.expect('B cannot approve own entry', t.call('b','approve_transaction',2), '42501');
select t.expect('A approves', t.call('a','approve_transaction',2), 'ok:1');
select t.expect('approved entry cannot be rejected by its approver', t.call('a','reject_transaction',2), 'P0001');

-- Other organisations
select t.expect('outsider cannot add to this org', t.add(3,'c',1), '42501');
select t.expect('outsider sees no rows', t.as_user('c', 'select 1 from transactions'), 'ok:0');

\o
\pset tuples_only on
\pset format unaligned
select case when ok then 'PASS ' else 'FAIL ' end || name from t.results order by n;
select format('RESULT %s passed, %s failed', count(*) filter (where ok), count(*) filter (where not ok)) from t.results;
do $$ begin
  if exists (select 1 from t.results where not ok) or (select count(*) from t.results) < 33 then
    raise exception 'approval rules failed';
  end if;
end $$;
