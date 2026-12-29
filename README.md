# Signal Engine

Type a name. Get one page: the point, what to do about it, and the facts behind it, with a link to every source.

It works for a company, an industry or a topic, and for whoever is asking: someone selling, buying, competing, interviewing or just curious. Facts come from free public records. Headlines and figures are picked by fixed rules, never written by a language model.

## Run it
```bash
npm install
```
```bash
npm run dev
```
Open http://localhost:3000. No keys are needed: live public sources answer, and your briefs are remembered in the browser. "See an example brief" shows a made-up company without calling anything.

## Turn things on
Copy `.env.example` to `.env.local`. Every setting is optional and explained there.

| To get | Set |
|---|---|
| Company filings, the most useful source | `SEC_USER_AGENT` with a contact, as the SEC requires |
| Economic data on a hosted site | `FRED_API_KEY`, [free](https://fred.stlouisfed.org/docs/api/api_key.html). Without it the public download is used, which does not answer every hosting provider (Vercel timed out) |
| News headlines | `PARALLEL_API_KEY`, from [Parallel](https://platform.parallel.ai): $1 per 1,000 requests, with $5 free a month once a card is on file. Each opened brief uses one or two. Results are never stored on the server, because Parallel's terms do not allow one person's results to be shown to another. Headlines must be clearly about the name and worth knowing, so the list can be short or empty |
| Web research | The same `PARALLEL_API_KEY`: $0.05 a brief, at most two requests. `RESEARCH_PER_DAY` limits how many a running copy of the server makes in a day (200). |
| Page check | `ANTHROPIC_API_KEY`: a small Claude model reads each finished page and the page shows what looks wrong, usually well under 1 cent. `CHECK_PER_DAY` limits checks per running copy of the server (500). Without a key, pages say they were not checked. |
| More room at two public records | `LDA_API_KEY` (lobbying) and `OPENFDA_API_KEY` (recalls), both free. Neither is needed |
| Steadier innovation data | `GITHUB_TOKEN` with no permissions, for a higher limit |
| Accounts, saved runs, background jobs | the Supabase values and `CRON_SECRET`, then apply `supabase/migrations` |
| Reading unusual requests with a model instead of rules | `LLM_PROVIDER`, its key, and both model names |

All other sources need no key. GDELT often refuses hosted servers, so only the reader's browser asks it, when nothing else gave headlines.

## Sources
Each brief asks only the ones that fit the name. All are free apart from Parallel.

| For | Asked |
|---|---|
| Listed companies | SEC filings, results releases and restructuring plans; how companies in the same field grew (`data/peers.json`) |
| Any company or organization | US contracts and grants, lobbying reports, clinical trials, recalls (FDA, CPSC, NHTSA), software flaws under attack (CISA), IT firms on site (US Department of Labor), industry figures, Wikipedia |
| Industries and topics | US contracts, open grants, rules with their dates, mentions in company filings, industry figures, GitHub |

Two files are built ahead of time, so they cost nothing during a brief. Rebuild them each quarter: `scripts/import-peers.py` and `scripts/import-lca.py`.

## How it works
`mission + memory -> sources in parallel -> model stack L1 to L6 -> saved run`, then `saved run -> brief` when the page is shown.

`lib/readout/brief.ts` turns a run into facts, each with points for how much it matters and how recent it is. `point.ts` joins them:

1. Figures from tagged data are ours to state and to do sums with. No cause is attached to them.
2. What a company says is shown as its own whole sentence, in quotation marks (`quotes.ts`), or not at all.
3. One topic from a fixed order leads: a signed merger, a new chief executive when the filing leaves no doubt, a filed plan, then the figures.
4. A completed purchase or sale, and every filing on a top office, stands in the summary with its date.

`known.ts` gathers all of that once. `claims.ts` holds the rules as a check that tests and `scripts/wide-check.ts` run; it never changes a page.

`steps.ts` says what to do about it for each kind of reader, `topic.ts` does the same for industries and topics, and `records.ts` ranks public records by commitment: money and rules, then work under way, then talk. The scores of the model stack are still worked out and saved, but the page does not show them.

| Folder | Job |
|---|---|
| `components`, `app` | The page and API routes |
| `lib/catalog` | Roles, situations, dimensions, signals, sources, templates |
| `lib/agents` | One file per public source, the reader of filing text, and the sample-data generator |
| `lib/model-stack` | Deterministic scoring, beliefs, weights, forecasts, backtest, hypotheses |
| `lib/readout` | The brief: which facts lead, their wording, and the copied text |
| `lib/pipeline` | Runs a request |
| `lib/llm` | Works out who or what a request is about and why, by rules or an optional model |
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
