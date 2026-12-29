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

## M19 - The latticework and nine more sources (28 Dec 2026)
Asked for by the owner: output was weak and thin, and gave no help in how to use it.
Each page now has one point, what to do about it, four facts at most, how sure we are, and when to look again. Nine frameworks, cut down to rules in `lib/readout/`:
1. Competing explanations: is the fall a real one, or a change in what is counted (deals, a lost week, currency)?
2. Them or the market: the middle growth of companies in the same field (`data/peers.json`, made by `scripts/import-peers.py`).
3. Where the profit went: more or less kept of each dollar.
4. Trigger events and their dates: plans, leaders, contracts, comment periods.
5. Commitment ladder: money and rules, then work, then talk. Talk never leads when money is on record.
6. MEDDPICC, cut down: who to ask, what to say, what would stop it, what we do not know.
7. Sureness as intelligence analysts write it (ICD 203): on record, our reading, unknown. Solid, Fair or Thin.
8. Signs to watch: what would confirm the reading and what would reverse it, with a date where there is one.
9. Rumelt's kernel: one diagnosis, then steps that follow from it.
Looked at and left out: Altman Z, Piotroski, Rule of 40, Five Forces, Ansoff, PESTLE, Wardley maps, Challenger, Jobs to be Done, Kotter and ADKAR. They need figures or inside knowledge that public records do not give.
New sources, all free and without a key: company peers (SEC figures), SEC full text search, LDA.gov lobbying reports, ClinicalTrials.gov, openFDA, CPSC and NHTSA recalls, Grants.gov, CISA. USAspending now also gives grants won, who pays, who wins and which contracts end. Results releases and plan filings are read for the company's own reasons, checked against the figures in the same release.
Parallel AI stays the news source only: $0.001 a request, at most two a brief. It could return some of this data, but the agencies' own records are free, exact and may be stored.
Decision: wording is made by fixed rules, so a brief costs nothing beyond the news search and never invents a figure.

Review of the output (28 Dec 2026): four readers gave 60 comments on 40 live briefs. Fixed as rules, not one by one:
- One-time gains are named and taken out of the margin (Medtronic: 35.6% of revenue, 14.4% without the MiniMed gain).
- Operating profit is checked against the income statement in the release. Honeywell files the total of its divisions under that name: $1.06B, when it was $740M.
- Praise ("strong execution") is no reason for growth, so it is not quoted as one.
- Contracts are looked up in the register, under the legal name. SpaceX went from nothing to $3.9B. Parent registrations are never used: they change, and count companies twice. A total far from the register is left out.
- Left as they are: Netflix's one-off expense a year ago is not taken out, and some fact cards have no date.

## M20 - Cited web research on every brief (28 Dec 2026)
Two searches by the owner came back empty: "Verizon Business" and "Safety and risk of personal AI agents for shopping". A line about US IT services showed while loading. Budget set by the owner: about $0.10 a run.
- Causes. The division was read as a topic, so no company source was asked. The question was cut to "AI agents". Records alone say little about divisions, private firms and questions. The loading page showed figures on the economy as if they were findings.
- One study per brief from Parallel's Responses API, "medium" effort, $0.05 a request, 35 to 45 seconds (`lib/agents/research.ts`). A second request is made only when the first fails within 30 seconds, never a third. A brief costs $0.05 as a rule and $0.102 at most, news included. `RESEARCH_PER_DAY` (200) limits each running copy of the server.
- The study leads for topics, questions, divisions and unlisted names. For a listed company with a point from its filings, the filings lead and the study stands below.
- A finding without a cited page is dropped. So are past, missing and weekend "results" dates, and anything on a private person. It is never called Solid, and the page says an AI wrote it.
- We check that a page was cited, not that it says the same. By hand, 8 findings were compared with their six pages. The figures matched; one supporting sentence (ACCC on scam products) was not in the text we could fetch.
- Kept only in the reader's browser, because Parallel's terms do not allow one person's results to be stored and shown to another. With accounts on, a study lasts as long as the page is open.
- This replaces the M19 decision that all wording comes from fixed rules.

## M21: say why, and show it (releases 1 and 2 of the red-team plan)
A review in the style of two consulting firms found causes nobody had stated, "we could not read why" next to a stored reason, and no chart. Nothing here adds to the cost of a run.
- Causes come only from what a company wrote or filed. Gone: "what wins customers comes first" and "cost, not demand". A field without its size-weighted figure gives no verdict.
- New from the filings (`lib/agents/report-facts.ts`, `edgar.ts`): the split by division, region or product; one-time amounts with a stated dollar size; signed work still to be delivered; visits and spend per visit; purchases and sales for a year instead of half. The report is read for at most 10 seconds. When it cannot be read, the page is simply without it.
- A split is used only when it adds up to the sales on the page. A division (Verizon Business) gets its figures from its parent's report.
- Study steps lose their place when a figure in them is in no finding. Amounts, percentages, dates and plain numbers only back their own kind, with rounding allowed. On the saved runs: 4 of 39 steps.
- "How sure we are" is two grades: the facts, and our reading. A reading only we make is never better than Fair.
- One chart under the headline (`lib/readout/exhibit.ts`): the split, else margin or growth over six quarters, else named rivals, else none. It takes the place of the card with the same fact, and its figures stand below as a table.
- Page order: headline, chart, steps, up to three facts, how sure and when to look again, up to three web findings. The rest is folded.
- Briefs saved before this say so (`lib/catalog/rules.ts`). Raise `RULES` when a run starts to collect something new.
- A one-time amount counts only when its sentence names this quarter, and a purchase only when it closed in it. For a division, everything the bought business added counts, or nothing: Verizon Business is down about 2.3% without Frontier, not 1.3%.
- Five reviewers read the change and confirmed about 30 defects. Two more read the fixes and found 10, most of them in less common cases. All fixed, with tests. Of 16 lines broken on purpose, the tests catch 16.
- Published (PR 14) and searched live: Honeywell, Pfizer, Target, Lockheed Martin, JPMorgan and Verizon Business all came back with a split and web research. Reading them showed three faults, fixed after: a head office that swung from plus to minus was left out (JPMorgan), names taken from tags were mangled, and "of the growth" was said when parts added up to more than the total.
- Still above the target of 330 words a page: 365 on average over 11 pages, 433 at most (Boeing).
- Checked against the filed reports of Tesla, Boeing, SpaceX and Verizon. Not checked: splits for Honeywell, Pfizer, Target, Lockheed Martin and JPMorgan, because the SEC file server refuses this workspace.

## Figures and quotations only
Rounds of wording rules did not carry over to companies we had not seen. Nearly every serious fault was our paraphrase of a filing, or a false "it does not say". That layer is gone.
- Out: reasons in our words, rates lifted out of sentences, one-time amounts and visits read from prose, names of successors, cost and dates of a plan, statements that a filing lacks something.
- In: whole sentences in quotation marks, two rates when report and release differ, a purchase or a jump in growth in the summary, a card for every filing that mentions the chief executive or finance chief and is not only about pay.
- `lib/readout/claims.ts` checks a page against this with a few structural rules.

## Blind exams (29 Dec 2026)
Pages of listed companies never looked up before, read by six AI readers, serious findings re-checked by two more. "Serious" is false or misleading, or the main news is missing.
| Version | Companies | With a serious fault |
| --- | --- | --- |
| 595776b | 56 | 8 |
| 727e798 | 63 new of 66 | 13 |
| 570bbd1 figures and quotations only | 72 | 9 |
| a5b1918 totals must fit together, near names, deals | 72 | 9 |
- Each fix held for its own causes, but new companies bring new ones. More rules do not lower the rate below about one page in eight.
- Trial of a one-pass AI check on the last 72 pages: a small and a medium model each caught 7 of the 9. The small one also stopped 4 pages with lesser faults and 2 without.
- Open serious faults of the last exam: a phrase in a company name cut off ("Jack in the Box"), names filed surname first (T. Rowe Price), a plan past its end date (Nutanix), a result read as a forecast (Insulet), a seasonal loss told as distress (Vail Resorts), the head of a region told as the chief executive (Monster), and separations or write-downs not told plainly (Genuine Parts, Corteva, Textron).

## M22 - A second reader for each page (29 Dec 2026)
The owner chose the AI check over publishing as a pilot.
- `lib/llm/page-check.ts`: `claude-haiku-5-5` reads the finished page once. The page shows what it flags above the headline, or says nothing was flagged, or that it was not checked (no key, a failure, or the day's limit).
- It reads the records part only: not headlines, and not web findings that stand next to the records. When the web study writes the page, it reads that.
- `/api/check`, `CHECK_PER_DAY` (500 per running copy of the server). The key is `ANTHROPIC_API_KEY` in Vercel.
- Not yet run against the real model: no key was set when it was built. The 7 of 9 in the trial was one run with AI readers, not this code.

The nine serious faults of the last exam, fixed where a general rule could (29 Dec 2026), and re-checked on those companies:
- A plan older than 120 days no longer leads (Nutanix). A result measured against guidance is not "what comes next" (Insulet). "CEO Americas" is not the chief executive (Monster).
- A loss now and a year ago, in a quarter with less than half the sales of the year's biggest, is told as a quiet quarter (Vail Resorts). The new `peak` figure comes with newly collected records only.
- A split done or ahead, and a write-down, get a card ahead of the field comparison (Corteva, Genuine Parts, Textron).
- Collected afresh, the nine pages read correctly on these points. A spin-off is no longer told as "a deal". Where a filing says only "the Transaction" or "the Separation" (Textron, Genuine Parts), the card says to open the filing; what is being sold or split is still not named on the page.
- A surname-first filing name beats funds that start with the typed name (T. Rowe Price). "Jack in the Box" is added to the list of listed names, which covers that one name only.
- A write-down's sale and a split told only in filings we do not open are still missed.

## Known limits
- Two tellings with no word or figure in common are still shown as two stories.
- News rules can only be judged on the live site, where the news key is.
- Wikipedia sometimes refuses hosted servers. The page then says so, and offers a near match instead of guessing.
- Private firms have little on record: lobbying, recalls, contracts and grants where there are any.
- USAspending.gov can take over 20 seconds. Listed companies wait 12 seconds for it, others 22, and the page says when it did not answer.
- `data/peers.json` is a snapshot. Run `scripts/import-peers.py` after each quarter's filings (mid February, May, August, November).
- New holding companies have no history yet, and interim results of foreign companies are not read.

## Pending / needs the owner
- Parallel billing: auto-reload off and a small prepaid balance. Sign its data processing addendum.
- Vercel Hobby is for personal, non-commercial use. A pilot for a business needs Pro.
- A lawyer's look at the terms page.
- Remove `TAVILY_API_KEY` and `CURRENTS_API_KEY` from Vercel; nothing reads them.
- Optional: free keys for openFDA and LDA.gov, for higher limits.
- `ANTHROPIC_API_KEY` in Vercel (Preview and Production), with a small prepaid balance, for the page check.
- On hold: the AI check of headlines.
