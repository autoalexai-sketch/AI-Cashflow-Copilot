#!/usr/bin/env bash
# Runs the approval-flow rules against a throwaway local Postgres.
# Never touches Supabase: a non-local SB_TEST_DB_URL is refused.
#
#   bash .claude/skills/verify/db-check.sh                 # Docker
#   SB_TEST_DB_URL=postgres://postgres@localhost:5432/postgres bash ...  # local Postgres
set -euo pipefail
export MSYS_NO_PATHCONV=1   # Git Bash on Windows: leave container paths alone
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
root="$(cd "$here/../../.." && pwd)"
db="sb_verify_$$"
cid=""

if [ -n "${SB_TEST_DB_URL:-}" ]; then
  if ! [[ "$SB_TEST_DB_URL" =~ ^postgres(ql)?://([^@/?]*@)?(localhost|127\.0\.0\.1)(:[0-9]+)?/[A-Za-z0-9_]+$ ]]; then
    echo "REFUSED: SB_TEST_DB_URL must point to localhost" >&2; exit 2
  fi
  admin() { psql -X -q -v ON_ERROR_STOP=1 "$SB_TEST_DB_URL" "$@"; }
  run()   { psql -X -q -v ON_ERROR_STOP=1 "${SB_TEST_DB_URL%/*}/$db" "$@"; }
  cleanup() { admin -c "drop database if exists $db" >/dev/null 2>&1 || true; }
else
  docker info >/dev/null 2>&1 || { echo "NOT RUN: start Docker or set SB_TEST_DB_URL" >&2; exit 2; }
  cid="$(docker run -d --rm -e POSTGRES_HOST_AUTH_METHOD=trust postgres:17-alpine)"
  admin() { docker exec -i "$cid" psql -X -q -v ON_ERROR_STOP=1 -h 127.0.0.1 -U postgres "$@"; }
  run()   { docker exec -i "$cid" psql -X -q -v ON_ERROR_STOP=1 -h 127.0.0.1 -U postgres -d "$db" "$@"; }
  cleanup() { docker rm -f "$cid" >/dev/null 2>&1 || true; }
fi
trap cleanup EXIT

ready=""
for _ in $(seq 1 60); do
  if admin -c 'select 1' >/dev/null 2>&1; then ready=1; break; fi
  sleep 1
done
[ -n "$ready" ] || { echo "NOT RUN: Postgres did not start" >&2; exit 2; }

admin -c "create database $db"
run < "$here/db-setup.sql"
run < "$root/supabase_001_schema_and_rls.sql"
run < "$here/db-after-schema.sql"

# Every migration that touches the approval functions, in date order. New ones
# are picked up by themselves.
n=0
for f in "$root"/supabase/migrations/*.sql; do
  case "$f" in *.rollback.sql) continue ;; esac
  grep -qE 'function public\.(tx_approval_guard|approve_transaction|reject_transaction|mark_transaction_paid)' "$f" || continue
  echo "migration: $(basename "$f")"
  run < "$f"
  n=$((n + 1))
done
[ "$n" -gt 0 ] || { echo "FAIL: no approval migrations found" >&2; exit 1; }

run < "$here/approval.sql"
