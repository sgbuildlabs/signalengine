-- Assertions against a migrated database. Any failure aborts psql with a non-zero exit code.
\set ON_ERROR_STOP on
\set QUIET on
set client_min_messages = warning;

create schema test;
grant usage on schema test to service_role;
create function test.ok(p boolean, what text) returns void language plpgsql as $$
begin if p is not true then raise exception 'FAILED: %', what; end if; raise info 'ok - %', what; end $$;
-- Runs a statement as a signed-in user (or anon when p_user is null) and reports rows affected or the error code.
create function test.as_user(p_user uuid, p_sql text) returns text language plpgsql as $$
declare n bigint; r text;
begin
  perform set_config('request.jwt.claims', case when p_user is null then '' else json_build_object('sub', p_user)::text end, true);
  execute format('set local role %I', case when p_user is null then 'anon' else 'authenticated' end);
  begin
    execute p_sql; get diagnostics n = row_count; r := n::text;
  exception when others then r := sqlstate;
  end;
  reset role;
  return r;
end $$;

\set a '''00000000-0000-4000-8000-00000000000a'''
\set b '''00000000-0000-4000-8000-00000000000b'''
insert into auth.users values (:a), (:b);

-- ---------- one row per user in every user table ----------
do $$
declare u uuid; r uuid; m uuid;
begin
  foreach u in array array['00000000-0000-4000-8000-00000000000a', '00000000-0000-4000-8000-00000000000b']::uuid[] loop
    r := gen_random_uuid(); m := gen_random_uuid();
    insert into missions (mission_id, user_id, mission) values (m, u, '{}');
    insert into runs (run_id, user_id, mission_id, entity, mission_type, horizon_days, status) values (r, u, m, 'e', 'growth', 90, 'queued');
    insert into raw_events (user_id, run_id, source) values (u, r, 'EDGAR');
    insert into signals (user_id, run_id, source, entity, mission_type, signal_type, raw_value, unit, ts) values (u, r, 'EDGAR', 'e', 'growth', 's', 1, 'x', now());
    insert into beliefs (user_id, entity, mission_type, signal_type, horizon_days, belief_key, posterior_mean, posterior_var) values (u, 'e', 'growth', 's', 90, 'k', 0, 1);
    insert into weights (user_id, entity, mission_type, source, horizon_days, default_weight, effective_weight) values (u, 'e', 'growth', 'EDGAR', 90, 1, 1);
    insert into forecasts (forecast_id, user_id, run_id, entity, mission_type, horizon_days, source, outcome_type, predicted, baseline, made_at, horizon_end) values ('f', u, r, 'e', 'growth', 90, 'EDGAR', 's', 1, 1, now(), now());
    insert into outcomes (user_id, entity, mission_type, horizon_days, outcome_type, actual_value, observed_at, source) values (u, 'e', 'growth', 90, 's', 1, now(), 'EDGAR');
    insert into model_outputs (user_id, run_id, entity, mission_type, horizon_days, model_name) values (u, r, 'e', 'growth', 90, 'm');
    insert into hypotheses (hypothesis_id, user_id, run_id, entity, mission_type, horizon_days, dimension, direction, claim, status, current_confidence) values ('h', u, r, 'e', 'growth', 90, 'd', 1, 'c', 'new', 0.5);
    insert into source_attempts (user_id, run_id, source, status) values (u, r, 'EDGAR', 'success');
    insert into jobs (user_id, run_id, job_type, status, payload, available_at) values (u, r, 'run_pipeline', 'queued', '{}', now() + interval '1 day');
    insert into run_events (user_id, run_id, seq, kind, phase, detail) values (u, r, 0, 'milestone', 'p', 'd');
  end loop;
end $$;

select test.ok((select count(*) = 0 from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind = 'r' and not c.relrowsecurity), 'RLS is enabled on every public table');
select test.ok((select count(*) = 13 from information_schema.columns where table_schema = 'public' and column_name = 'user_id'), 'all 13 user tables are covered below');

do $$
declare t text; a uuid := '00000000-0000-4000-8000-00000000000a'; b uuid := '00000000-0000-4000-8000-00000000000b'; authored boolean;
begin
  for t in select table_name from information_schema.columns where table_schema = 'public' and column_name = 'user_id' order by 1 loop
    authored := t in ('missions', 'outcomes');
    perform test.ok(test.as_user(a, format('select 1 from public.%I', t)) = '1', t || ': a user reads exactly their own row');
    perform test.ok(test.as_user(null, format('select 1 from public.%I', t)) = '42501', t || ': anon has no access');
    perform test.ok(test.as_user(a, format('update public.%I set user_id = user_id where user_id = %L', t, b)) = case when authored then '0' else '42501' end, t || ': no update of another user''s row');
    perform test.ok(test.as_user(a, format('update public.%I set user_id = %L', t, b)) = '42501', t || ': a row cannot be handed to another user');
    perform test.ok(test.as_user(a, format('insert into public.%I (user_id) values (%L)', t, b)) = '42501', t || ': no insert on behalf of another user');
    perform test.ok(test.as_user(a, format('truncate public.%I', t)) = '42501', t || ': no truncate');
    perform test.ok(test.as_user(a, format('delete from public.%I where user_id = %L', t, b)) = case when t = 'jobs' then '42501' else '0' end, t || ': no delete of another user''s row');
    if not authored then
      perform test.ok(test.as_user(a, format('insert into public.%I (user_id) values (%L)', t, a)) = '42501', t || ': derived data is not user-writable');
    end if;
  end loop;
  foreach t in array array['source_reliability', 'cache', 'rate_limits'] loop
    perform test.ok(test.as_user(a, format('insert into public.%I default values', t)) = '42501', t || ': no user insert');
    perform test.ok(test.as_user(a, format('delete from public.%I', t)) = '42501', t || ': no user delete');
    perform test.ok(test.as_user(null, format('select 1 from public.%I', t)) = '42501', t || ': anon has no access');
  end loop;
  perform test.ok(test.as_user(a, 'select 1 from public.source_reliability') = '11', 'signed-in users may read source reliability');
  perform test.ok(test.as_user(a, 'select 1 from public.cache') = '42501' and test.as_user(a, 'select 1 from public.rate_limits') = '42501', 'cache and rate limits are private');
  perform test.ok(test.as_user(a, format('insert into public.missions (user_id, mission) values (%L, ''{}'')', a)) = '1', 'a user may author missions');
  perform test.ok(test.as_user(a, 'delete from public.missions') = '2', 'and delete them');
  perform test.ok(test.as_user(a, 'delete from public.runs') = '1', 'a user may delete their runs');
  perform test.ok(not exists (select 1 from public.signals s where s.user_id = a) and not exists (select 1 from public.jobs j where j.user_id = a)
    and exists (select 1 from public.signals s where s.user_id = b), 'deleting a run removes its artifacts and job, and only those');
end $$;

select test.ok(not has_function_privilege(r, p.oid, 'execute'), p.proname || ': not callable by ' || r)
  from pg_proc p, unnest(array['anon', 'authenticated']) r where p.pronamespace = 'public'::regnamespace and p.prosecdef;
select test.ok(count(*) = 8 and bool_and(has_function_privilege('service_role', p.oid, 'execute') and p.proconfig @> array['search_path=""']),
  'the 8 functions are callable by the service role and pin search_path') from pg_proc p where p.pronamespace = 'public'::regnamespace and p.prosecdef;
select test.ok(count(*) = 2, 'run_events and runs are published to Realtime') from pg_publication_tables where pubname = 'supabase_realtime' and tablename in ('runs', 'run_events');

do $$ begin
  begin
    insert into runs (run_id, user_id, parent_run_id, entity, mission_type, horizon_days, status)
      select gen_random_uuid(), '00000000-0000-4000-8000-00000000000a', run_id, 'e', 'growth', 90, 'queued' from runs where user_id = '00000000-0000-4000-8000-00000000000b';
    raise exception 'FAILED: challenge of another user''s run';
  exception when foreign_key_violation then raise info 'ok - a challenge cannot hang off another user''s run'; end;
end $$;

-- ---------- jobs ----------
set role service_role;
truncate jobs;
create temp table c as select * from claim_job(60);
select test.ok(count(*) = 0, 'nothing to claim on an empty queue') from c;
insert into jobs (user_id, run_id, job_type, status, payload) select user_id, run_id, 'run_pipeline', 'queued', '{}' from runs;
insert into jobs (user_id, job_type, status, payload, available_at) values (:b, 'later', 'retry_scheduled', '{}', now() + interval '1 hour'), (:b, 'done', 'succeeded', '{}', now()), (:b, 'dead', 'failed', '{}', now());
insert into c select * from claim_job(60);
select test.ok(count(*) = 1 and min(attempts) = 1 and min(status) = 'running' and min(lock_token) is not null, 'a due job is claimed and counted') from c;
select test.ok(status = 'running', 'its run is marked running') from runs where run_id = (select run_id from c);
select test.ok(count(*) = 0, 'locked, future and finished jobs are not claimed') from claim_job(60);
update jobs set locked_at = now() - interval '61 seconds' where job_id = (select job_id from c);
create temp table c2 as select * from claim_job(60);
select test.ok(c2.job_id = c.job_id and c2.attempts = 2 and c2.lock_token <> c.lock_token, 'a stale lock is reclaimed under a new token') from c, c2;
update jobs set locked_at = now() - interval '61 seconds', attempts = 8 where job_id = (select job_id from c);
select test.ok(count(*) = 1 and min(attempts) = 9, 'a job that crashed on its last attempt is handed out once more to be closed') from claim_job(60);

-- ---------- rate limits ----------
select test.ok((acquire_rate_limit('T', 2, 60) ->> 'ok')::boolean and (acquire_rate_limit('T', 2, 60) ->> 'ok')::boolean, 'requests within the limit pass');
select test.ok(not (r ->> 'ok')::boolean and (r ->> 'retry_after_ms')::int between 1 and 60000, 'the next is refused with a wait') from acquire_rate_limit('T', 2, 60) r;
select test.ok((acquire_rate_limit('U', 1, 60) ->> 'ok')::boolean, 'sources are independent');
select test.ok(not (acquire_rate_limit('Z', 0, 60) ->> 'ok')::boolean, 'a limit of zero refuses everything');
update rate_limits set window_start = window_start - interval '61 seconds' where source = 'T';
select test.ok((acquire_rate_limit('T', 2, 60) ->> 'ok')::boolean, 'a new window opens');
select set_rate_limit_backoff('T', now() + interval '10 minutes'), set_rate_limit_backoff('T', now() + interval '1 minute'), set_rate_limit_backoff('V', now() + interval '5 minutes');
select test.ok(not (r ->> 'ok')::boolean and (r ->> 'retry_after_ms')::int > 590000, 'a pause blocks and is never shortened') from acquire_rate_limit('T', 2, 60) r;
select test.ok(not (acquire_rate_limit('V', 9, 1) ->> 'ok')::boolean, 'a pause works for a source not seen before');

-- ---------- housekeeping ----------
insert into cache (key_hash, value, expires_at) values ('old', '1', now() - interval '1 second'), ('new', '1', now() + interval '1 hour');
select purge_operational_data();
select test.ok(count(*) = 1 and min(key_hash) = 'new', 'expired cache entries are purged') from cache;
truncate jobs, cache, rate_limits;
reset role;

-- ---------- account deletion ----------
delete from auth.users;
do $$
declare t text; n int;
begin
  for t in select table_name from information_schema.columns where table_schema = 'public' and column_name = 'user_id' loop
    execute format('select count(*) from public.%I', t) into n;
    perform test.ok(n = 0, t || ': emptied when the account is deleted');
  end loop;
end $$;
insert into auth.users values (:a), (:b);
