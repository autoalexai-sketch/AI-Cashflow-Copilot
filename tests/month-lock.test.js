// Month lock rules, checked on a throwaway local Postgres (never a real
// database). Needs the Postgres server binaries: skipped where they are
// missing, but a missing Postgres is a failure in CI. PG_BIN overrides the path.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync, spawnSync } = require('node:child_process');

const MIGRATION = path.join(__dirname, '../supabase/migrations/20261229_month_lock_check_new_date.sql');
const ROLLBACK = MIGRATION.replace(/\.sql$/, '.rollback.sql');

function findPgBin() {
  if (process.env.PG_BIN) return process.env.PG_BIN;
  const root = '/usr/lib/postgresql';
  if (!fs.existsSync(root)) return null;
  return fs.readdirSync(root)
    .sort((a, b) => Number(b) - Number(a))
    .map(v => path.join(root, v, 'bin'))
    .find(dir => fs.existsSync(path.join(dir, 'initdb'))) || null;
}

const bin = findPgBin();
const skip = !bin && !process.env.CI ? 'Postgres server binaries not found' : false;

const ORG = "'00000000-0000-0000-0000-00000000000a'";
const OTHER = "'00000000-0000-0000-0000-00000000000b'";
// November is locked for ORG only; October and December are open.
const FIXTURE = `
  drop schema public cascade;
  create schema public;
  create table public.locked_months (org_id uuid, year_month text, primary key (org_id, year_month));
  create table public.transactions (id int primary key, org_id uuid not null, date date not null, amount numeric not null);
`;
const ROWS = `
  insert into public.transactions values
    (1, ${ORG}, '2026-11-12', 100), (2, ${ORG}, '2026-12-05', 100), (3, ${OTHER}, '2026-12-05', 100);
  insert into public.locked_months values (${ORG}, '2026-11');
`;

test('month lock', { skip }, async t => {
  assert.ok(bin, 'Postgres server binaries are required in CI');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sb-lock-'));
  const data = path.join(dir, 'data');
  // Drop PG* so nothing can point psql at another database.
  const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith('PG')));
  const run = (cmd, args) => execFileSync(path.join(bin, cmd), args, { env, stdio: 'ignore' });
  const psql = sql => spawnSync(path.join(bin, 'psql'),
    ['-X', '-q', '-At', '-v', 'ON_ERROR_STOP=1', '-h', dir, '-U', 'postgres', '-d', 'postgres'],
    { env, input: sql, encoding: 'utf8' });
  const ok = sql => { const r = psql(sql); assert.equal(r.status, 0, r.stderr); return r.stdout.trim(); };
  const refused = sql => {
    const r = psql(sql);
    assert.notEqual(r.status, 0, 'expected the month lock to refuse: ' + sql);
    assert.match(r.stderr, /This month is locked/);
  };
  const reset = () => {
    ok(FIXTURE);
    ok(fs.readFileSync(MIGRATION, 'utf8'));
    ok(ROWS);
  };

  try {
    run('initdb', ['-D', data, '-U', 'postgres', '-A', 'trust']);
    run('pg_ctl', ['-D', data, '-w', '-l', path.join(dir, 'log'), '-o', `-c listen_addresses='' -k ${dir}`, 'start']);
    ok('create role anon; create role authenticated;');

    await t.test('a row cannot be moved from an open month into a locked one', () => {
      reset();
      refused("update public.transactions set date = '2026-11-30' where id = 2");
      assert.equal(ok('select date from public.transactions where id = 2'), '2026-12-05');
    });
    await t.test('a row cannot be moved out of a locked month', () => {
      reset();
      refused("update public.transactions set date = '2026-12-01' where id = 1");
    });
    await t.test('a row in a locked month cannot be added, edited or deleted', () => {
      reset();
      refused(`insert into public.transactions values (9, ${ORG}, '2026-11-01', 5)`);
      refused('update public.transactions set amount = 1 where id = 1');
      refused('delete from public.transactions where id = 1');
    });
    await t.test('open months still work, including moves between them', () => {
      reset();
      ok(`insert into public.transactions values (9, ${ORG}, '2026-12-01', 5)`);
      ok('update public.transactions set amount = 1 where id = 2');
      ok("update public.transactions set date = '2026-10-31' where id = 2");
      ok('delete from public.transactions where id = 2');
      assert.equal(ok('select string_agg(id::text, \',\' order by id) from public.transactions'), '1,3,9');
    });
    await t.test("one organisation's lock does not affect another", () => {
      reset();
      ok("update public.transactions set date = '2026-11-30' where id = 3");
    });
    await t.test('after the month is unlocked, rows can move into it', () => {
      reset();
      ok('delete from public.locked_months');
      ok("update public.transactions set date = '2026-11-30' where id = 2");
    });
    await t.test('the rollback script restores the old behaviour', () => {
      reset();
      ok(fs.readFileSync(ROLLBACK, 'utf8'));
      ok("update public.transactions set date = '2026-11-30' where id = 2");
      refused('update public.transactions set amount = 1 where id = 1');
    });
  } finally {
    spawnSync(path.join(bin, 'pg_ctl'), ['-D', data, '-m', 'immediate', '-w', 'stop'], { env, stdio: 'ignore' });
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
