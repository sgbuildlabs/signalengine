-- Remaining domain and operational tables, additive columns, RLS and grants.
-- Access model: users read (and may delete) what they own; only the service role writes derived data and jobs,
-- so nobody can forge work or results for the service-role worker. missions and outcomes are user-authored.

-- ---------- missions ----------
create table missions (
  mission_id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text,
  mission jsonb not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index idx_missions_user_updated on missions(user_id, updated_at desc);

-- ---------- runs ----------
-- real keeps only ~7 significant digits, which would make stored scores differ from the computed ones.
alter table runs
  alter column composite type double precision,
  alter column confidence type double precision,
  alter column score_range_low type double precision,
  alter column score_range_high type double precision,
  add column parent_run_id uuid,
  add column modification jsonb,
  add column is_challenge boolean generated always as (parent_run_id is not null or modification is not null) stored,
  add column mission jsonb,
  add column evidence_mode text not null default 'demo' check (evidence_mode in ('live', 'demo')),
  add column dimensions jsonb,
  add column record jsonb,
  add column error text,
  add constraint runs_status_check check (status in ('queued', 'running', 'completed', 'failed')) not valid,
  add constraint runs_mission_id_fkey foreign key (mission_id) references missions(mission_id) on delete set null,
  add constraint runs_run_user_key unique (run_id, user_id),
  -- Composite so a challenge can only hang off a run of the same user.
  add constraint runs_parent_fkey foreign key (parent_run_id, user_id) references runs(run_id, user_id) on delete cascade;
-- False when no source gave anything to judge. Such a run is kept but never becomes a baseline. Same rule as hasEvidence().
alter table runs add column has_evidence boolean generated always as
  (coalesce((record #>> '{model,output,explanation,weighted_reliability}')::double precision, 0) > 0) stored;
create index idx_runs_memory_key on runs(user_id, entity, mission_type, horizon_days, completed_at desc)
  where status = 'completed' and not is_challenge and has_evidence;
create index idx_runs_parent on runs(parent_run_id) where parent_run_id is not null;
create index idx_runs_mission on runs(mission_id) where mission_id is not null;

-- ---------- raw_events ----------
create table raw_events (
  raw_event_id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  run_id uuid references runs(run_id) on delete cascade,
  source text not null,
  entity text,
  title text,
  source_url text,
  external_id text,
  content_hash text,
  published_at timestamptz,
  fetched_at timestamptz not null default now(),
  raw_json jsonb
);
create index idx_raw_events_user_run on raw_events(user_id, run_id);
create index idx_raw_events_run on raw_events(run_id);

-- ---------- signals / model_outputs / run_events / jobs ----------
alter table signals
  alter column signal_id set default gen_random_uuid(),
  alter column raw_value type double precision,
  alter column z_score type double precision,
  alter column ewma type double precision,
  alter column momentum type double precision,
  alter column decay_weight type double precision,
  alter column reliability_weight type double precision,
  alter column final_weight type double precision,
  alter column contribution type double precision,
  alter column confidence type double precision,
  add column horizon_days int,
  add column window_days int,
  add column cusum_state text,
  add column source_url text,
  add column raw_ref text,
  add constraint signals_raw_event_id_fkey foreign key (raw_event_id) references raw_events(raw_event_id) on delete set null not valid;
create index idx_signals_run on signals(run_id);
create index idx_signals_raw_event on signals(raw_event_id) where raw_event_id is not null;

alter table model_outputs
  alter column model_output_id set default gen_random_uuid(),
  alter column output_score type double precision,
  alter column confidence type double precision,
  alter column score_range_low type double precision,
  alter column score_range_high type double precision;
create index idx_outputs_run on model_outputs(run_id);

alter table run_events
  alter column event_id set default gen_random_uuid(),
  add column seq int;
update run_events e set seq = o.n
  from (select event_id, row_number() over (partition by run_id order by ts, event_id) - 1 as n from run_events) o
  where o.event_id = e.event_id;
alter table run_events
  alter column seq set not null,
  add constraint run_events_run_seq_key unique (run_id, seq);

alter table jobs
  alter column job_id set default gen_random_uuid(),
  add column run_id uuid references runs(run_id) on delete cascade,
  add constraint jobs_status_check check (status in ('queued', 'running', 'succeeded', 'failed', 'retry_scheduled')) not valid,
  add constraint jobs_run_type_key unique (run_id, job_type);
create index idx_jobs_user on jobs(user_id);

-- Deleting a run or an account removes everything derived from it.
do $$
declare t text;
begin
  foreach t in array array['runs', 'signals', 'model_outputs', 'jobs', 'run_events'] loop
    execute format('alter table %I drop constraint if exists %I', t, t || '_user_id_fkey');
    execute format('alter table %I add constraint %I foreign key (user_id) references auth.users(id) on delete cascade', t, t || '_user_id_fkey');
  end loop;
  foreach t in array array['signals', 'model_outputs', 'run_events'] loop
    execute format('alter table %I drop constraint if exists %I', t, t || '_run_id_fkey');
    execute format('alter table %I add constraint %I foreign key (run_id) references runs(run_id) on delete cascade', t, t || '_run_id_fkey');
  end loop;
end $$;

-- ---------- memory between runs ----------
create table beliefs (
  user_id uuid not null references auth.users(id) on delete cascade,
  entity text not null,
  mission_type text not null,
  signal_type text not null,
  horizon_days int not null,
  -- The model stack's own key for this belief, returned verbatim.
  belief_key text not null,
  prior_mean double precision,
  prior_var double precision,
  posterior_mean double precision not null,
  posterior_var double precision not null,
  last_obs_ts timestamptz,
  updated_at timestamptz not null default now(),
  primary key (user_id, entity, mission_type, signal_type, horizon_days)
);

create table weights (
  user_id uuid not null references auth.users(id) on delete cascade,
  entity text not null,
  mission_type text not null,
  source text not null,
  horizon_days int not null,
  default_weight double precision not null,
  observed_weight double precision,
  effective_weight double precision not null,
  hit_rate double precision,
  sample_n int not null default 0,
  updated_at timestamptz not null default now(),
  primary key (user_id, entity, mission_type, source, horizon_days)
);

-- Forecast and hypothesis ids are derived by the model stack, so they are text and unique only within their scope.
create table forecasts (
  forecast_id text not null,
  user_id uuid not null references auth.users(id) on delete cascade,
  run_id uuid not null references runs(run_id) on delete cascade,
  entity text not null,
  mission_type text not null,
  horizon_days int not null,
  source text not null,
  outcome_type text not null,
  predicted double precision not null,
  baseline double precision not null,
  made_at timestamptz not null,
  horizon_end timestamptz not null,
  actual double precision,
  error double precision,
  resolved_at timestamptz,
  primary key (user_id, entity, mission_type, horizon_days, forecast_id)
);
create index idx_forecasts_open on forecasts(user_id, entity, mission_type, horizon_days, horizon_end) where resolved_at is null;
create index idx_forecasts_run on forecasts(run_id);

create table hypotheses (
  hypothesis_id text not null,
  user_id uuid not null references auth.users(id) on delete cascade,
  mission_id uuid references missions(mission_id) on delete set null,
  run_id uuid references runs(run_id) on delete set null,
  entity text not null,
  mission_type text not null,
  horizon_days int not null,
  dimension text not null,
  direction smallint not null check (direction in (-1, 1)),
  claim text not null,
  status text not null check (status in ('new', 'strengthening', 'weakening', 'stable', 'invalidated')),
  previous_confidence double precision,
  current_confidence double precision not null,
  evidence_for jsonb not null default '[]',
  evidence_against jsonb not null default '[]',
  invalidation_conditions jsonb not null default '[]',
  updated_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  primary key (user_id, entity, mission_type, horizon_days, hypothesis_id)
);
create index idx_hypotheses_run on hypotheses(run_id) where run_id is not null;
create index idx_hypotheses_mission on hypotheses(mission_id) where mission_id is not null;

create table outcomes (
  outcome_id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  entity text not null,
  mission_type text not null,
  horizon_days int not null,
  outcome_type text not null,
  actual_value double precision not null,
  observed_at timestamptz not null,
  source text not null,
  raw_ref text,
  unique (user_id, entity, mission_type, horizon_days, outcome_type, source, observed_at)
);

create table source_attempts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  run_id uuid not null references runs(run_id) on delete cascade,
  source text not null,
  status text not null,
  error_message text,
  started_at timestamptz,
  completed_at timestamptz,
  records_returned int not null default 0,
  unique (run_id, source)
);
create index idx_source_attempts_user_run on source_attempts(user_id, run_id);

-- ---------- global operational tables ----------
create table source_reliability (
  source text primary key,
  base_reliability double precision not null,
  freshness_half_life_days int not null,
  expected_lag_days int not null default 0,
  default_weight double precision not null,
  default_weight_cap double precision not null default 1.0,
  notes text
);
-- Mirrors lib/catalog/sources.ts; scripts/test-db.sh fails when the two drift apart.
insert into source_reliability (source, base_reliability, freshness_half_life_days, default_weight, default_weight_cap, notes) values
  ('EDGAR',      0.95, 60, 0.30, 0.45, 'SEC EDGAR'),
  ('GDELT',      0.70, 14, 0.22, 0.35, 'GDELT'),
  ('FRED',       0.90, 60, 0.14, 0.30, 'FRED, Federal Reserve Bank of St. Louis'),
  ('WIKIMEDIA',  0.75, 14, 0.14, 0.30, 'Wikimedia Pageviews'),
  ('HACKERNEWS', 0.55, 14, 0.10, 0.20, 'Hacker News (Algolia)'),
  ('FEDREG',     0.90, 45, 0.16, 0.30, 'US Federal Register'),
  ('GITHUB',     0.55, 30, 0.10, 0.20, 'GitHub search'),
  ('REDDIT',     0.40, 7,  0.06, 0.12, 'Reddit');

-- Responses from public sources, shared by all runs. Holds no user data, hence no user_id and no user access.
create table cache (
  key_hash text primary key,
  source text,
  value jsonb not null,
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);
create index idx_cache_expires on cache(expires_at);

create table rate_limits (
  source text not null,
  window_start timestamptz not null,
  count int not null,
  backoff_until timestamptz,
  updated_at timestamptz not null default now(),
  primary key (source, window_start)
);

-- ---------- RLS ----------
do $$
declare t text; p record;
begin
  for p in select tablename, policyname from pg_policies
    where schemaname = 'public' and tablename in ('runs', 'signals', 'model_outputs', 'jobs', 'run_events') loop
    execute format('drop policy %I on %I', p.policyname, p.tablename);
  end loop;

  -- Service role writes everything here, on behalf of the verified user.
  foreach t in array array['runs', 'raw_events', 'signals', 'beliefs', 'weights', 'forecasts', 'outcomes',
    'model_outputs', 'hypotheses', 'source_attempts', 'jobs', 'run_events', 'missions'] loop
    execute format('alter table %I enable row level security', t);
    execute format('revoke all on %I from public, anon, authenticated', t);
    execute format('grant all on %I to service_role', t);
    execute format('grant select on %I to authenticated', t);
    execute format('create policy %I on %I for select to authenticated using (user_id = (select auth.uid()))', 'select_own_' || t, t);
    if t <> 'jobs' then
      execute format('grant delete on %I to authenticated', t);
      execute format('create policy %I on %I for delete to authenticated using (user_id = (select auth.uid()))', 'delete_own_' || t, t);
    end if;
  end loop;

  foreach t in array array['missions', 'outcomes'] loop
    execute format('grant insert, update on %I to authenticated', t);
    execute format('create policy %I on %I for insert to authenticated with check (user_id = (select auth.uid()))', 'insert_own_' || t, t);
    execute format('create policy %I on %I for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()))', 'update_own_' || t, t);
  end loop;

  foreach t in array array['source_reliability', 'cache', 'rate_limits'] loop
    execute format('alter table %I enable row level security', t);
    execute format('revoke all on %I from public, anon, authenticated', t);
    execute format('grant all on %I to service_role', t);
  end loop;
end $$;
grant select on source_reliability to authenticated;
create policy "source_reliability_read" on source_reliability for select to authenticated using (true);

-- ---------- Realtime ----------
do $$
declare t text;
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime' and not puballtables) then
    foreach t in array array['run_events', 'runs'] loop
      if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t) then
        execute format('alter publication supabase_realtime add table public.%I', t);
      end if;
    end loop;
  end if;
end $$;
