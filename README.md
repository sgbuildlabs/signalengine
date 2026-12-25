# Signal Engine

Know what is changing around an account before you walk into the room.

Signal Engine turns free public evidence into a short brief for IT services leaders: what moved, why it matters to your role, how sure we are, what to ask next, and what would change the view. Every number comes from fixed formulas. A language model may help with wording, never with figures.

## Run it
```bash
npm install
```
```bash
npm run dev
```
Open http://localhost:3000. No keys are needed: you get sample data and your readouts are remembered in the browser.

## Turn things on
Copy `.env.example` to `.env.local`. Every setting is optional and explained there.

| To get | Set |
|---|---|
| Company filings in live mode | `SEC_USER_AGENT` with a contact, as the SEC requires |
| Economic data in live mode on a hosted site | `FRED_API_KEY`, [free](https://fred.stlouisfed.org/docs/api/api_key.html). Without it the public download is used, which does not answer every hosting provider (Vercel timed out) |
| Steadier innovation data | `GITHUB_TOKEN` with no permissions, for a higher limit |
| Accounts, saved runs, background jobs | the Supabase values and `CRON_SECRET`, then apply `supabase/migrations` |
| Plain-language parsing and write-up by a model | `LLM_PROVIDER`, its key, and both model names |

Other live sources (GDELT, Wikimedia, Hacker News, Federal Register, GitHub) need no key.

## How it works
`mission + memory -> sources in parallel -> model stack L1 to L6 -> readout -> memory`

| Folder | Job |
|---|---|
| `components`, `app` | The cockpit and API routes |
| `lib/catalog` | Roles, situations, dimensions, signals, sources, templates |
| `lib/agents` | One file per public source, plus the sample-data generator |
| `lib/model-stack` | Deterministic scoring, beliefs, weights, forecasts, backtest, hypotheses |
| `lib/readout` | Numbers to plain language |
| `lib/pipeline` | Runs a mission; re-scores a run when you challenge it |
| `lib/llm` | Optional wording and intent parsing, with a check that rejects any number we did not compute |
| `lib/storage`, `lib/jobs`, `supabase` | Saved runs, queue, schema with row-level security |

Two ways to run, one pipeline:
- **No database.** The run streams back in one request and the browser keeps the memory.
- **Supabase.** Runs are queued, a worker processes them and progress arrives through Realtime with polling as backup. The worker starts on enqueue and is nudged while someone waits. `vercel.json` adds a daily sweep, which every Vercel plan allows; use a shorter schedule if yours permits.

## Test
```bash
npm run typecheck && npm test
```
```bash
npm run test:db
```
```bash
npm run test:e2e
```
`test:db` needs local PostgreSQL binaries and starts a throwaway cluster. `test:e2e` needs Playwright's Chromium.

Design docs are in `docs/`, build status and decisions in `PROGRESS.md`.
