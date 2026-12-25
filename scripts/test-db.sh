#!/usr/bin/env bash
# Applies all migrations to a throwaway Postgres and tests access rules, functions and the Supabase store.
# Needs Postgres 15+ binaries and node_modules. Optional: POSTGREST_BIN=/path/to/postgrest also tests over HTTP.
set -euo pipefail
root=$(cd "$(dirname "$0")/.." && pwd)

bin=${PG_BIN:-}
if [ -z "$bin" ]; then
  for d in $(ls -d /usr/lib/postgresql/*/bin /opt/homebrew/opt/postgresql@*/bin 2>/dev/null | sort -Vr) \
           "$(dirname "$(command -v initdb || echo /none/initdb)")"; do
    if [ -x "$d/initdb" ] && [ -x "$d/pg_ctl" ]; then bin=$d; break; fi
  done
fi
[ -n "$bin" ] || { echo "Postgres server binaries not found; set PG_BIN" >&2; exit 1; }

# The path must stay short: Unix socket names are limited to about 100 characters.
dir=$(mktemp -d /tmp/signal-db.XXXXXX)
# Postgres refuses to run as root.
as_pg=()
if [ "$(id -u)" = 0 ]; then
  chown postgres "$dir"
  as_pg=(runuser -u postgres --)
fi
cleanup() {
  [ -z "${rest_pid:-}" ] || kill "$rest_pid" 2>/dev/null || true
  (cd "$dir" && "${as_pg[@]}" "$bin/pg_ctl" -D "$dir/data" -m immediate stop >/dev/null 2>&1) || true
  rm -rf "$dir"
}
trap cleanup EXIT

cd "$dir"
export PGHOST=$dir PGPORT=${TEST_DB_PORT:-54399} PGUSER=postgres PGDATABASE=postgres
"${as_pg[@]}" "$bin/initdb" -D "$dir/data" -U postgres -A trust -E UTF8 --no-sync >/dev/null
"${as_pg[@]}" "$bin/pg_ctl" -D "$dir/data" -l "$dir/log" -w -o "-k $dir -p $PGPORT -c listen_addresses='' -c fsync=off -c wal_level=logical" start >/dev/null \
  || { cat "$dir/log" >&2; exit 1; }

run() { psql -Xq -v ON_ERROR_STOP=1 "$@"; }
run < "$root/supabase/tests/stubs.sql"
for f in "$root"/supabase/migrations/*.sql; do
  echo "applying $(basename "$f")"
  run -1 < "$f"
done
run < "$root/supabase/tests/database.sql" >/dev/null 2>"$dir/assertions" || { cat "$dir/assertions" >&2; exit 1; }
sed 's/^.*INFO: *//' "$dir/assertions"
grep -q 'ok - weights: emptied' "$dir/assertions"

# ---------- concurrency: many real sessions at once ----------
user=00000000-0000-4000-8000-00000000000a
run -c "insert into jobs (user_id, job_type, status, payload) select '$user', 'load-' || n, 'queued', '{}' from generate_series(1, 40) n"
seq 40 | xargs -P 10 -I{} psql -XqtA -v ON_ERROR_STOP=1 -c "select job_id from claim_job(60)" > "$dir/claims"
[ "$(sort -u "$dir/claims" | grep -c .)" = 40 ] || { echo "FAILED: concurrent claims overlapped or were missed" >&2; exit 1; }
echo "ok - 40 jobs claimed by 10 sessions exactly once each"

run -c "update jobs set status = 'queued', locked_at = null, lock_token = null where job_type in ('load-1', 'load-2')"
run -c "begin; select job_id from claim_job(60); select pg_sleep(3); commit" >/dev/null &
holder=$!
for _ in $(seq 50); do
  [ "$(run -tA -c "select count(*) from pg_stat_activity where wait_event = 'PgSleep'")" = 1 ] && break
  sleep 0.1
done
[ "$(PGOPTIONS='-c lock_timeout=1000' run -tA -c "select count(*) from claim_job(60)")" = 1 ] || { echo "FAILED: a claim in progress blocks others" >&2; exit 1; }
wait "$holder"
echo "ok - a claim in progress is skipped, not waited for"

seq 60 | xargs -P 12 -I{} psql -XqtA -v ON_ERROR_STOP=1 -c "select acquire_rate_limit('LOAD', 10, 600) ->> 'ok'" > "$dir/tokens"
[ "$(grep -c true "$dir/tokens")" = 10 ] && [ "$(grep -c false "$dir/tokens")" = 50 ] || { echo "FAILED: rate limit is not atomic" >&2; exit 1; }
echo "ok - 60 concurrent requests get exactly 10 tokens"
run -c "truncate jobs, rate_limits"

cd "$root"
npx tsx supabase/tests/roundtrip.ts
if [ -n "${POSTGREST_BIN:-}" ]; then
  export POSTGREST_JWT_SECRET=throwaway-secret-for-local-tests-only POSTGREST_URL=http://127.0.0.1:${TEST_REST_PORT:-54398}
  PGRST_DB_URI="postgres:///postgres?host=$dir&port=$PGPORT&user=authenticator" PGRST_DB_SCHEMAS=public PGRST_DB_ANON_ROLE=anon \
    PGRST_JWT_SECRET=$POSTGREST_JWT_SECRET PGRST_SERVER_PORT=${POSTGREST_URL##*:} PGRST_SERVER_HOST=127.0.0.1 "$POSTGREST_BIN" >"$dir/rest.log" 2>&1 &
  rest_pid=$!
  for _ in $(seq 50); do curl -s -o /dev/null --noproxy '*' "$POSTGREST_URL/" && break; sleep 0.2; done
  npx tsx supabase/tests/roundtrip.ts || { tail -20 "$dir/rest.log" >&2; exit 1; }
fi
echo "database tests passed"
