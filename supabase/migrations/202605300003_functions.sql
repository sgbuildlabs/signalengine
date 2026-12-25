-- Server-side operations that must be atomic. Callable by the service role only.

-- Claims the next due job. A 'running' job whose lock is older than p_lock_seconds belongs to a crashed worker and is
-- reclaimed. attempts may end up above max_attempts when the last attempt crashed: the worker then records the failure.
create function public.claim_job(p_lock_seconds int default 180)
returns setof public.jobs
language plpgsql security definer set search_path = '' as $$
declare v public.jobs;
begin
  select * into v from public.jobs j
  where (j.status in ('queued', 'retry_scheduled') and j.available_at <= now())
     or (j.status = 'running' and (j.locked_at is null
         or j.locked_at < now() - make_interval(secs => greatest(coalesce(p_lock_seconds, 180), 1))))
  order by j.available_at, j.created_at
  for update skip locked
  limit 1;
  if not found then return; end if;

  update public.jobs j
  set status = 'running', locked_at = now(), lock_token = gen_random_uuid()::text, attempts = j.attempts + 1, updated_at = now()
  where j.job_id = v.job_id
  returning j.* into v;

  update public.runs r set status = 'running' where r.run_id = v.run_id and r.status = 'queued';
  return next v;
end $$;

-- One token from a source's shared budget. A window opens at its first request rather than on a clock boundary,
-- so "1 per 5 seconds" really spaces requests 5 seconds apart.
create function public.acquire_rate_limit(p_source text, p_max int, p_window_seconds double precision)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_now timestamptz;
  v_until timestamptz;
  v_row public.rate_limits;
begin
  perform pg_advisory_xact_lock(hashtextextended('rate_limit:' || p_source, 0));
  v_now := clock_timestamp();

  select max(l.backoff_until) into v_until from public.rate_limits l where l.source = p_source;
  if v_until > v_now then
    return jsonb_build_object('ok', false, 'retry_after_ms', ceil(extract(epoch from v_until - v_now) * 1000));
  end if;

  select * into v_row from public.rate_limits l where l.source = p_source order by l.window_start desc limit 1;
  if found and v_row.window_start + make_interval(secs => p_window_seconds) > v_now then
    if v_row.count >= p_max then
      return jsonb_build_object('ok', false, 'retry_after_ms',
        ceil(extract(epoch from v_row.window_start + make_interval(secs => p_window_seconds) - v_now) * 1000));
    end if;
    update public.rate_limits l set count = l.count + 1, updated_at = v_now
    where l.source = p_source and l.window_start = v_row.window_start;
    return jsonb_build_object('ok', true, 'retry_after_ms', 0);
  end if;

  if p_max < 1 then
    return jsonb_build_object('ok', false, 'retry_after_ms', ceil(p_window_seconds * 1000));
  end if;
  delete from public.rate_limits l where l.source = p_source;
  insert into public.rate_limits (source, window_start, count, updated_at) values (p_source, v_now, 1, v_now);
  return jsonb_build_object('ok', true, 'retry_after_ms', 0);
end $$;

-- Pauses a source for everyone, e.g. after a 429. Never shortens a pause that is already in place.
create function public.set_rate_limit_backoff(p_source text, p_until timestamptz)
returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform pg_advisory_xact_lock(hashtextextended('rate_limit:' || p_source, 0));
  update public.rate_limits l set backoff_until = greatest(l.backoff_until, p_until), updated_at = clock_timestamp()
  where l.source = p_source;
  if not found then
    insert into public.rate_limits (source, window_start, count, backoff_until) values (p_source, clock_timestamp(), 0, p_until);
  end if;
end $$;

-- Persists a finished run and everything derived from it in one transaction. Rows are prepared by
-- lib/storage/save-payload.ts. Saving the same run again changes nothing, so a retried job cannot count evidence twice.
create function public.save_run_record(p_user_id uuid, p_payload jsonb)
returns text
language plpgsql security definer set search_path = '' as $$
declare
  v_in public.runs := jsonb_populate_record(null::public.runs, p_payload -> 'run');
  v_run public.runs;
  v_memory jsonb := p_payload -> 'memory';
begin
  insert into public.runs (run_id, user_id, parent_run_id, entity, mission_type, horizon_days, mission, evidence_mode, status, created_at)
  values (v_in.run_id, p_user_id, v_in.parent_run_id, v_in.entity, v_in.mission_type, v_in.horizon_days, v_in.mission,
    v_in.evidence_mode, 'running', v_in.created_at)
  on conflict (run_id) do nothing;

  select * into v_run from public.runs r where r.run_id = v_in.run_id and r.user_id = p_user_id for update;
  if not found then
    raise exception 'run % does not belong to this user', v_in.run_id using errcode = '42501';
  end if;
  if v_run.status = 'completed' then return 'already_saved'; end if;

  -- Two runs on the same subject must fold into memory one after the other.
  perform pg_advisory_xact_lock(hashtextextended(
    jsonb_build_array('memory', p_user_id, v_in.entity, v_in.mission_type, v_in.horizon_days)::text, 0));

  update public.runs r set
    parent_run_id = coalesce(r.parent_run_id, v_in.parent_run_id), modification = v_in.modification,
    entity = v_in.entity, mission_type = v_in.mission_type, horizon_days = v_in.horizon_days, mission = v_in.mission,
    evidence_mode = v_in.evidence_mode, composite = v_in.composite, confidence = v_in.confidence,
    confidence_label = v_in.confidence_label, score_range_low = v_in.score_range_low, score_range_high = v_in.score_range_high,
    prior_run_id = v_in.prior_run_id, dimensions = v_in.dimensions, record = v_in.record,
    status = 'completed', error = null, completed_at = v_in.completed_at
  where r.run_id = v_in.run_id
  returning * into v_run;

  insert into public.raw_events (user_id, run_id, source, entity, title, source_url, external_id, published_at, raw_json)
  select p_user_id, v_in.run_id, e.source, v_in.entity, e.title, e.source_url, e.external_id, e.published_at, e.raw_json
  from jsonb_populate_recordset(null::public.raw_events, p_payload -> 'raw_events') e;

  insert into public.signals (user_id, run_id, source, entity, mission_type, horizon_days, signal_type, raw_value, unit, window_days,
    z_score, ewma, momentum, cusum_state, decay_weight, reliability_weight, final_weight, contribution, confidence, source_url, raw_ref, trace, ts)
  select p_user_id, v_in.run_id, s.source, v_in.entity, v_in.mission_type, v_in.horizon_days, s.signal_type, s.raw_value, s.unit, s.window_days,
    s.z_score, s.ewma, s.momentum, s.cusum_state, s.decay_weight, s.reliability_weight, s.final_weight, s.contribution, s.confidence, s.source_url, s.raw_ref, s.trace, s.ts
  from jsonb_populate_recordset(null::public.signals, p_payload -> 'signals') s;

  insert into public.source_attempts (user_id, run_id, source, status, error_message, started_at, completed_at, records_returned)
  select p_user_id, v_in.run_id, a.source, a.status, a.error_message, a.started_at, a.completed_at, coalesce(a.records_returned, 0)
  from jsonb_populate_recordset(null::public.source_attempts, p_payload -> 'source_attempts') a
  on conflict (run_id, source) do nothing;

  insert into public.model_outputs (user_id, run_id, entity, mission_type, horizon_days, model_name, output_score, confidence,
    score_range_low, score_range_high, explanation_json, allowed_numbers)
  values (p_user_id, v_in.run_id, v_in.entity, v_in.mission_type, v_in.horizon_days, 'model_stack', v_in.composite, v_in.confidence,
    v_in.score_range_low, v_in.score_range_high, p_payload -> 'explanation', p_payload -> 'allowed_numbers');

  -- A challenge is a what-if, and a run without evidence is an outage. Neither may teach the system anything, whatever the caller sent.
  if v_run.is_challenge or not v_run.has_evidence or v_memory is null or jsonb_typeof(v_memory) = 'null' then return 'saved'; end if;

  insert into public.beliefs as b (user_id, entity, mission_type, signal_type, horizon_days, belief_key, prior_mean, prior_var, posterior_mean, posterior_var, last_obs_ts)
  select p_user_id, v_in.entity, v_in.mission_type, n.signal_type, v_in.horizon_days, n.belief_key, n.prior_mean, n.prior_var, n.posterior_mean, n.posterior_var, n.last_obs_ts
  from jsonb_populate_recordset(null::public.beliefs, v_memory -> 'beliefs') n
  on conflict (user_id, entity, mission_type, signal_type, horizon_days) do update set
    belief_key = excluded.belief_key, prior_mean = excluded.prior_mean, prior_var = excluded.prior_var, posterior_mean = excluded.posterior_mean,
    posterior_var = excluded.posterior_var, last_obs_ts = excluded.last_obs_ts, updated_at = now()
  where b.last_obs_ts is null or excluded.last_obs_ts >= b.last_obs_ts;

  insert into public.weights as w (user_id, entity, mission_type, source, horizon_days, default_weight, observed_weight, effective_weight, hit_rate, sample_n)
  select p_user_id, v_in.entity, v_in.mission_type, n.source, v_in.horizon_days, n.default_weight, n.observed_weight, n.effective_weight, n.hit_rate, n.sample_n
  from jsonb_populate_recordset(null::public.weights, v_memory -> 'weights') n
  on conflict (user_id, entity, mission_type, source, horizon_days) do update set
    default_weight = excluded.default_weight, observed_weight = excluded.observed_weight, effective_weight = excluded.effective_weight,
    hit_rate = excluded.hit_rate, sample_n = excluded.sample_n, updated_at = now()
  where excluded.sample_n >= w.sample_n;

  -- The run a forecast came from may have been deleted while this run was in progress.
  insert into public.forecasts as f (forecast_id, user_id, run_id, entity, mission_type, horizon_days, source, outcome_type, predicted, baseline, made_at, horizon_end, actual, error, resolved_at)
  select n.forecast_id, p_user_id, n.run_id, v_in.entity, v_in.mission_type, v_in.horizon_days, n.source, n.outcome_type, n.predicted, n.baseline, n.made_at, n.horizon_end, n.actual, n.error, n.resolved_at
  from jsonb_populate_recordset(null::public.forecasts, v_memory -> 'forecasts') n
  where exists (select 1 from public.runs r where r.run_id = n.run_id and r.user_id = p_user_id)
  on conflict (user_id, entity, mission_type, horizon_days, forecast_id) do update set
    actual = excluded.actual, error = excluded.error, resolved_at = excluded.resolved_at
  where f.resolved_at is null;

  insert into public.outcomes (user_id, entity, mission_type, horizon_days, outcome_type, actual_value, observed_at, source, raw_ref)
  select p_user_id, v_in.entity, v_in.mission_type, v_in.horizon_days, n.outcome_type, n.actual, n.resolved_at, n.source, 'forecast:' || n.forecast_id
  from jsonb_populate_recordset(null::public.forecasts, v_memory -> 'forecasts') n
  where n.actual is not null and n.resolved_at is not null
  on conflict do nothing;

  insert into public.hypotheses as h (hypothesis_id, user_id, run_id, entity, mission_type, horizon_days, dimension, direction, claim, status,
    previous_confidence, current_confidence, evidence_for, evidence_against, invalidation_conditions, created_at, updated_at)
  select n.hypothesis_id, p_user_id, v_in.run_id, v_in.entity, v_in.mission_type, v_in.horizon_days, n.dimension, n.direction, n.claim, n.status,
    n.previous_confidence, n.current_confidence, n.evidence_for, n.evidence_against, n.invalidation_conditions, n.created_at, n.updated_at
  from jsonb_populate_recordset(null::public.hypotheses, v_memory -> 'hypotheses') n
  on conflict (user_id, entity, mission_type, horizon_days, hypothesis_id) do update set
    run_id = excluded.run_id, dimension = excluded.dimension, direction = excluded.direction, claim = excluded.claim, status = excluded.status,
    previous_confidence = excluded.previous_confidence, current_confidence = excluded.current_confidence, evidence_for = excluded.evidence_for,
    evidence_against = excluded.evidence_against, invalidation_conditions = excluded.invalidation_conditions,
    created_at = excluded.created_at, updated_at = excluded.updated_at
  where excluded.updated_at >= h.updated_at;

  return 'saved';
end $$;

-- Everything a run needs to remember about one subject, read as one snapshot.
create function public.load_entity_memory(
  p_user_id uuid, p_entity text, p_mission_type text, p_horizon_days int,
  p_max_open int, p_max_resolved int, p_max_hypotheses int)
returns jsonb
language sql stable security definer set search_path = '' as $$
  with base_runs as (
    select r.* from public.runs r
    where r.user_id = p_user_id and r.entity = p_entity and r.mission_type = p_mission_type and r.horizon_days = p_horizon_days
      and r.status = 'completed' and not r.is_challenge and r.has_evidence
  )
  select jsonb_build_object(
    'beliefs', coalesce((select jsonb_agg(to_jsonb(b) - 'user_id') from public.beliefs b
      where b.user_id = p_user_id and b.entity = p_entity and b.mission_type = p_mission_type and b.horizon_days = p_horizon_days), '[]'),
    'weights', coalesce((select jsonb_agg(to_jsonb(w) - 'user_id') from public.weights w
      where w.user_id = p_user_id and w.entity = p_entity and w.mission_type = p_mission_type and w.horizon_days = p_horizon_days), '[]'),
    'hypotheses', coalesce((select jsonb_agg(to_jsonb(h) - 'user_id' order by h.updated_at desc, h.hypothesis_id) from (
      select * from public.hypotheses x
      where x.user_id = p_user_id and x.entity = p_entity and x.mission_type = p_mission_type and x.horizon_days = p_horizon_days
      order by x.updated_at desc, x.hypothesis_id limit p_max_hypotheses) h), '[]'),
    'open_forecasts', coalesce((select jsonb_agg(to_jsonb(f) - 'user_id') from (
      select * from public.forecasts x
      where x.user_id = p_user_id and x.entity = p_entity and x.mission_type = p_mission_type and x.horizon_days = p_horizon_days
        and x.resolved_at is null
      order by x.horizon_end, x.forecast_id limit p_max_open) f), '[]'),
    'resolved_forecasts', coalesce((select jsonb_agg(to_jsonb(f) - 'user_id') from (
      select * from public.forecasts x
      where x.user_id = p_user_id and x.entity = p_entity and x.mission_type = p_mission_type and x.horizon_days = p_horizon_days
        and x.resolved_at is not null
      order by x.resolved_at desc, x.forecast_id limit p_max_resolved) f), '[]'),
    'prior_run', (select jsonb_build_object('run_id', r.run_id, 'created_at', r.created_at, 'score', r.composite,
        'confidence', r.confidence, 'dimensions', r.dimensions)
      from base_runs r order by r.completed_at desc, r.created_at desc limit 1),
    'run_count', (select count(*) from base_runs)
  )
$$;

-- Deletes a run with its artifacts and challenges. When it was the last run with evidence on its subject, what was learned from it goes too.
create function public.delete_run(p_user_id uuid, p_run_id uuid)
returns boolean
language plpgsql security definer set search_path = '' as $$
declare v public.runs; t text;
begin
  delete from public.runs r where r.run_id = p_run_id and r.user_id = p_user_id returning * into v;
  if not found then return false; end if;
  if v.is_challenge or exists (select 1 from public.runs r
    where r.user_id = p_user_id and r.entity = v.entity and r.mission_type = v.mission_type and r.horizon_days = v.horizon_days
      and r.status = 'completed' and not r.is_challenge and r.has_evidence) then
    return true;
  end if;
  foreach t in array array['beliefs', 'weights', 'forecasts', 'hypotheses'] loop
    execute format('delete from public.%I where user_id = $1 and entity = $2 and mission_type = $3 and horizon_days = $4', t)
      using p_user_id, v.entity, v.mission_type, v.horizon_days;
  end loop;
  -- Outcomes the user entered stay; those observed while resolving forecasts go.
  delete from public.outcomes o where o.user_id = p_user_id and o.entity = v.entity and o.mission_type = v.mission_type
    and o.horizon_days = v.horizon_days and o.raw_ref like 'forecast:%';
  return true;
end $$;

-- Deletes everything about one subject and question, over all time windows: runs in any state, their artifacts, and memory.
create function public.delete_subject(p_user_id uuid, p_entity text, p_mission_type text)
returns void
language plpgsql security definer set search_path = '' as $$
declare t text;
begin
  foreach t in array array['runs', 'beliefs', 'weights', 'forecasts', 'hypotheses'] loop
    execute format('delete from public.%I where user_id = $1 and entity = $2 and mission_type = $3', t)
      using p_user_id, p_entity, p_mission_type;
  end loop;
  delete from public.outcomes o where o.user_id = p_user_id and o.entity = p_entity and o.mission_type = p_mission_type
    and o.raw_ref like 'forecast:%';
end $$;

-- Housekeeping, run by the worker.
create function public.purge_operational_data()
returns void
language sql security definer set search_path = '' as $$
  delete from public.cache where expires_at < now();
  delete from public.jobs where status in ('succeeded', 'failed') and updated_at < now() - interval '30 days';
$$;

-- Supabase grants execute on new functions to anon and authenticated by default.
do $$
declare f text;
begin
  foreach f in array array[
    'claim_job(int)', 'acquire_rate_limit(text, int, double precision)', 'set_rate_limit_backoff(text, timestamptz)',
    'save_run_record(uuid, jsonb)', 'load_entity_memory(uuid, text, text, int, int, int, int)',
    'delete_run(uuid, uuid)', 'delete_subject(uuid, text, text)', 'purge_operational_data()'] loop
    execute format('revoke all on function public.%s from public, anon, authenticated', f);
    execute format('grant execute on function public.%s to service_role', f);
  end loop;
end $$;
