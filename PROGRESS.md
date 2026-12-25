# Progress

Resume here after a context reset. Requirements baseline: `docs/` (the canonical `SIGNAL_ENGINE_SPEC.md`
is not in the repo or Drive; the design docs restate its rules).

## Milestones
- [x] M0 Shared contracts, catalogs, mission schema (`lib/types`, `lib/catalog`)
- [x] M1 Model stack L1-L6, beliefs, weights, forecasts, backtest, hypotheses, sensitivity (`lib/model-stack`)
- [x] M2 Source agents + demo evidence + cache/rate limits (`lib/agents`)
- [x] M3 Schema, RLS, stores, job queue, worker (`supabase`, `lib/storage`, `lib/jobs`)
- [x] M4 LLM client, intent parsing, numeric validator (`lib/llm`)
- [x] M5 Pipeline, readout, challenge, API routes (`lib/pipeline`, `lib/readout`, `app/api`)
- [x] M6 UX (cockpit, live lanes, readout, ledger, interrogation)
- [x] M7 Adversarial review (48 confirmed findings, all fixed or noted), browser tests, docs, draft PR
- [ ] M8 Smoke test live sources, Supabase and a model with real access
  - Done: SEC EDGAR and FRED answered with real data, run through the full pipeline (Microsoft, Nike).
  - GDELT and Wikimedia: reached, but both rate-limited the shared cloud address. Success path not seen live.
  - Not tried: Hacker News, Federal Register, Wikipedia title search (blocked by the development network), GitHub, Reddit, hosted Supabase, a real model.

## Decisions
- One pure pipeline (`mission + memory -> RunRecord`). Storage is an adapter, so demo and Supabase modes share all logic.
- No Supabase: the browser keeps memory (localStorage) and sends it with each run. Works on stateless hosting.
- Evidence is `demo` (deterministic, labelled sample data, fictional accounts) or `live` (free public sources).
- EWMA and CUSUM are recomputed over trailing history each run, so a re-run never advances state twice.
- Beliefs only absorb evidence newer than what they have seen; same-day re-runs do not inflate confidence.
- LLM is optional. Without a key: rule-based intent parsing and template narration.
- Innovation source is GitHub search; talent signal is HN hiring mentions plus FRED openings.

## Pending / needs the owner
- Supabase project + keys, LLM key, `SEC_USER_AGENT` contact string (SEC requires one).
- Allow source hosts in this cloud environment to smoke-test live agents.
