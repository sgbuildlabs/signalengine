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
  - Done on the deployed site: Wikimedia, Hacker News, Federal Register, GitHub search. GDELT answered in part.
  - To check once deployed: GitHub verified accounts, GDELT with overlapping requests, FRED with `FRED_API_KEY` (the keyless download times out on Vercel).
  - Not tried: Reddit, hosted Supabase, a real model.
- [x] M9 Live-data fixes: only notices and projects about the target count, no links to strangers' projects, 25 s limit per source

- [x] M10 Redesign after owner feedback ("restrictive, confusing, bad colours, sources not answering, why only IT services")
  - Input: one box, a name is enough. Role, situation, question and time window are no longer asked.
  - Output: headline from the strongest facts, what it usually means, three changes with quotes, three questions, key numbers, news.
  - Filings are opened and quoted; results releases newer than the last report replace older figures; foreign companies' yearly accounts are read.
  - Checked with live SEC, USAspending, Federal Register, GitHub, Census and BLS data on about 35 names.
  - An independent review found 24 problems (wrong company, wrong CEO news, quarter-on-quarter growth shown as yearly, others). All were fixed, most with a test.
  - Checked on the preview deployment: Wikipedia and Hacker News answer. GDELT timed out for all three names, so news is the weak spot; the Federal Register refused two of three requests (HTTP 403).
  - Not confirmed: GDELT answering a reader's own browser.
- [x] M11 News from Currents: live, checked with eight names.
- [x] M12 Business stories first, shopping offers left out. Live.
- [ ] M13 Root causes behind weak results, from 52 live searches that gave 70 confirmed problems. Built and rerun locally; the Currents headline rules need a live check.
  - Name: decided once per run (`resolveEntity`), then every source looks for the same organisation. "Meta", "Delta" and "Uber" now reach their filings.
  - Request: a short text is the whole subject; a stated role sets the purpose; "A vs B" opens the comparison.
  - News: each headline is scored for being about the organisation and useful. Fewer, or none, beats wrong ones.
  - Honesty: "could not check", "no filings under this name" and "nothing changed" are three different messages.
  - Foreign companies: the SEC data service lacks the 2026 figures of many (Toyota, Infosys, Sony), so they are read from the report itself.

## Decisions
- A second-string source (Hacker News, Federal Register, Wikipedia, GitHub) gets 10 s, then the brief goes on without it.
- A misspelling is corrected only when Wikipedia answered and has no such page. Otherwise the page says that it could not check.
- Headlines are fetched when a brief is opened, so they are as new as the visit. The server keeps each reply for six hours to save requests.
- The brief is worked out from the saved run when shown, so older runs follow new wording. No database change was needed.
- A brief never guesses: no usable sentence in a release gives "has just published new results" and a link.
- Private companies have few public records. The page says so and points to news and questions.
- The model stack still runs unseen. The follow-up box, the working, the flags and the setup form were removed.
- Relevance: Federal Register documents count when the title or summary names the target; for company names that are everyday words (Visa, Target) a corporate cue is required.
- GitHub: companies are read only from an organisation GitHub has verified and that carries their name. For themes, projects are counted but only the search is linked.
- One pure pipeline (`mission + memory -> RunRecord`). Storage is an adapter, so demo and Supabase modes share all logic.
- No Supabase: the browser keeps memory (localStorage) and sends it with each run. Works on stateless hosting.
- Evidence is `demo` (deterministic, labelled sample data, fictional accounts) or `live` (free public sources).
- EWMA and CUSUM are recomputed over trailing history each run, so a re-run never advances state twice.
- Beliefs only absorb evidence newer than what they have seen; same-day re-runs do not inflate confidence.
- LLM is optional. Without a key: rule-based intent parsing. The brief itself never uses a model.
- Innovation source is GitHub search; talent signal is HN hiring mentions plus FRED openings.

## M14 - What the live run showed (26 Dec 2026)
58 searches on the live site after M13. Fixed: headlines about namesakes, law firm notices and ratings, the same event told twice, wrong industries (health clubs, waste, charities), growth that mixed restated and original figures, a plant closure told as a company-wide restructuring, and records listed as "had nothing" that were never searched.
Decision: news rules judge by the summary under a title where they can. Rules on the shape of a title alone dropped real stories.

## M15 - Repeated stories and weak headlines (27 Dec 2026)
Cause 1: two stories were matched by counting shared words. `lib/agents/same-event.ts` compares what happened, and lets places, names and figures set two events apart.
Cause 2: a story passed when the name and any business word were in one title. `headlines.ts` now asks what part the name plays, and marks down one person's story, a bare price move, opening hours and teasers, unless the event is grave (`GRAVE`).
Cause 3: weak stories filled the list up to three. They no longer do.
Decision: change these rules only against `tests/fixtures/news-weeks.json`, not one headline at a time. Text written for a test is not live news, so check the live site as well.

## M16 - Tavily instead of Currents (27 Dec 2026)
Why: Currents' free plan allows AI workflows for testing only, and an AI check of headlines is the likely next step. Tavily's help pages allow live use on the free plan, public display, caching and passing results to a model, and ask for no credit line.
Compared 25 or so sources. Second choice: Webz.io (about $5 of free use a month, but its users must accept its terms). Not allowed for this use: Google News RSS, Bing News RSS, NYT, the free Guardian key, Finnhub.
Cost: 1,000 requests a month, one or two per brief. Currents gave 250 a day.
Checked on the preview, 45 names, the same day as Currents, scored by judges who did not know the source: names with something useful 31-32 -> 42, useful headlines 60 -> 86-89, weak ones 16-17 -> 44-48 (share of useful 75% -> about 63%). Repeats stayed at 2-3.
After that, ten investor-tip and market-report sites were left out, in `NOT_PRESS`. Not through Tavily's `exclude_domains`: tried live, it took 8 seconds and left Salesforce, GE and Pepsi with nothing.
Still weak: opinion, share talk and small local items from ordinary papers. Word rules cannot settle those; the AI check could.

## M17 - Parallel instead of Tavily (27 Dec 2026)
Asked for by the owner. M16 was live first and worked. Exa was never used by the app.
How: `lib/agents/parallel.ts`, "fast" mode, 10 results a request (more cost ten times as much), one or two requests per brief: at most $0.002.
It searches the whole web, so pages without a date are dropped.
Its terms do not allow results to be stored for or shown to other users, so the shared six-hour cache is gone. They also ask that the app's users accept terms at least as protective of Parallel; the app has no such page yet.
Checked on the preview with a real key, 45 names, two judges per list who did not know which service was which: useful new headlines 101-102 of 132 (Tavily 82 of 129), wrong company 0 (Tavily 2-3), names with something useful 42 (Tavily 40-41), useful and from a known publisher 92 (Tavily 70). Median answer about 1 second.
The first version took one headline in five from sites nobody signs for. `lib/agents/press.ts` lists recognised press; other sites now only fill in below three stories.
Then nine repeats were left, so the same-event rules learned job cuts, results and leadership changes told days apart; saudipress.com is blocked for passing off old stories as new. The counts above are from before these last fixes.
Nothing useful found: Harvard University, American Red Cross, Healthcare staffing.

## M18 - Terms and privacy page (28 Dec 2026)
`app/terms/page.tsx`. Needed because Parallel requires visitors to accept terms as protective as its own; FRED requires our terms to bind visitors to its terms, a privacy policy and a notice; the Census Bureau and BLS require notices, now below every page (`app/layout.tsx`).
Agreement is the line under the search box. The privacy part describes what the code does: update it when a source, storage or model changes.
The owner chose "Signal Engine" as the name and gave the contact address. Not reviewed by a lawyer.
FRED series `BAA10Y` was removed: it is Moody's copyright and may not be redistributed without its written consent. The two series left come from the Federal Reserve Board and BLS.
Open: Parallel wants its data processing addendum signed before personal data is sent to it.

## Known limits
- Two tellings with no word or figure in common are still shown as two stories.
- News rules can only be judged on the live site, where the news key is.
- Wikipedia sometimes refuses hosted servers. The page then says so, and offers a near match instead of guessing.
- Private firms, universities and public bodies have little beyond news and a description. Grants are not searched, only contracts won.

## Pending / needs the owner
- Supabase project + keys, LLM key, `SEC_USER_AGENT` contact string (SEC requires one).
- Allow source hosts in this cloud environment to smoke-test live agents.
