#!/usr/bin/env python3
"""Builds data/vendor-staffing.json from the US Department of Labor's visa disclosure files.

Run it once a quarter, after the Department publishes a new file (needs `pip install openpyxl`, about 1.5 GB of downloads):

    python3 scripts/import-lca.py 2023 2026 [folder to keep the downloads in]

Each labor condition application names the employer and, when the worker sits at another company, that company. Only
certified applications for computer occupations with such a second company are kept, and of those only the two names,
the number of positions and the quarter. The files also hold names, phones and emails of contacts: those are never read.
"""
import collections, concurrent.futures, datetime, json, os, re, subprocess, sys, tempfile, unicodedata
from urllib.parse import urljoin

PAGE = 'https://www.dol.gov/agencies/eta/foreign-labor/performance'
OUT = os.path.join(os.path.dirname(__file__), '..', 'data', 'vendor-staffing.json')
WANTED = ['CASE_NUMBER', 'CASE_STATUS', 'DECISION_DATE', 'EMPLOYER_NAME', 'SOC_CODE', 'TOTAL_WORKER_POSITIONS', 'SECONDARY_ENTITY_BUSINESS_NAME']
# A client is kept when vendors filed for at least this many positions there over all quarters.
MIN_POSITIONS = 10

SUFFIXES = {'inc', 'incorporated', 'corp', 'corporation', 'co', 'company', 'companies', 'ltd', 'limited', 'plc', 'llc', 'llp', 'lp', 'pvt', 'private',
            'na', 'usa', 'us', 'america', 'americas', 'group', 'holdings', 'holding', 'com', 'and'}
NOT_A_CLIENT = re.compile(r'^(n ?a|none|no|yes|tbd|same|various|not applicable|client|end client|self|office( address)?|employees?|residential address|fully|various locations)$')
# People who work from home: no company, and an address that is nobody's business.
AT_HOME = re.compile(r'\b(residen\w*|remote\w*|telecommut\w*|telework\w*|beneficiar\w*|work(ing)? from home|home (address|office|location|based|worksite|work)|(employee|worker)s? (home|house|apartment)|home)$'
                     r'|\b(residence|beneficiar\w*|telecommut\w*|home (address|office))\b|^\d+ .*\b(st|street|ave|avenue|rd|road|dr|drive|ln|lane|blvd|ct|court|cir|circle|way|pl|place|pkwy|parkway|ter|terrace|trl|trail|apt|unit|suite)\b', re.I)


def key(name):
    """Same company, same key: case, punctuation and legal suffixes do not matter."""
    text = unicodedata.normalize('NFKD', str(name)).encode('ascii', 'ignore').decode().lower()
    text = re.split(r'\b(?:d/?b/?a|through|via|c/o|end client)\b', text)[0]
    text = re.sub(r"[.'’]", '', re.sub(r'\.com\b', ' ', text)).replace('&', ' and ')
    words = re.sub(r'[^a-z0-9]+', ' ', text).strip()
    # "CVS Health (Remote Work Location)" is CVS Health; "Remote Location" is nobody.
    words = re.sub(r'\b(?:remote(?:ly)?|telework\w*|telecommut\w*|wfh)\b.*$', '', re.sub(r'^home worksite ', '', words)).strip()
    words = re.sub(r'\bnational association$', '', words).split()
    # "Bank of America" ends in its name, not in a suffix.
    while len(words) > 1 and words[-1] in SUFFIXES and words[-2] != 'of': words.pop()
    if len(words) > 1 and words[0] == 'the': words = words[1:]
    return ' '.join(words)


def links():
    """{(year, quarter): address}, as linked from the Department's page: the folder differs from year to year."""
    html = subprocess.run(['curl', '-sfL', '-m', '60', PAGE], capture_output=True, text=True, check=True).stdout
    return {(int(y), int(q)): urljoin(PAGE, href) for href, y, q in re.findall(r'href="([^"]*/LCA_Dis\w*_Data_FY(\d{4})_Q(\d)\.xlsx)"', html)}


def fetch(url, path):
    if not os.path.exists(path):
        subprocess.run(['curl', '-sfL', '--retry', '2', '-m', '900', '-o', path + '.part', url], check=True)
        os.replace(path + '.part', path)
    return path


def clean(value):
    """Some files hold their text as formulas: ="Nike, Inc." """
    text = str(value if value is not None else '').strip()
    return text[2:-1].strip() if text.startswith('="') and text.endswith('"') else text


def fiscal(value):
    """The federal year starts in October."""
    if not isinstance(value, (datetime.date, datetime.datetime)):
        text = clean(value)[:10]
        value = datetime.datetime.strptime(text, '%m/%d/%Y' if '/' in text else '%Y-%m-%d')
    return f'{value.year + (value.month >= 10)}Q{(value.month + 2) // 3 % 4 + 1}'


def read(path):
    """{case: (quarter, employer, client, positions)} of one file, None for a case that is not (or no longer) certified."""
    import openpyxl
    sheet = openpyxl.load_workbook(path, read_only=True).worksheets[0]
    sheet.reset_dimensions()
    rows = sheet.iter_rows(values_only=True)
    header = [clean(h).upper() for h in next(rows)]
    at = [header.index(name) for name in WANTED]
    out = {}
    for row in rows:
        case, status, decided, employer, soc, positions, client = (row[i] if i < len(row) else None for i in at)
        client = clean(client)
        if clean(status).lower() != 'certified':
            out[clean(case)] = None
            continue
        if not client or not clean(soc).startswith('15-1'): continue
        try: n, quarter = int(float(clean(positions) or 0)), fiscal(decided)
        except ValueError: continue
        if clean(employer) and 0 < n <= 500: out[clean(case)] = (quarter, clean(employer), client, n)
    return out


def main(first, last, folder):
    files = {k: v for k, v in sorted(links().items()) if first <= k[0] <= last}
    cases = {}
    with concurrent.futures.ProcessPoolExecutor(os.cpu_count() or 1) as pool:
        jobs = [(k, pool.submit(read, fetch(url, os.path.join(folder, f'{k[0]}q{k[1]}.xlsx')))) for k, url in files.items()]
        # The files of a year may overlap. The latest one has the last word on a case.
        for k, job in jobs:
            rows = job.result()
            cases.update(rows)
            print(f'FY{k[0]} Q{k[1]}: {sum(r is not None for r in rows.values())} filings', flush=True)
    quarters = [f'{y}Q{q}' for y, q in files]
    counts = collections.defaultdict(lambda: collections.defaultdict(collections.Counter))
    names = collections.defaultdict(collections.Counter)
    totals = [0] * len(quarters)
    for quarter, employer, client, n in filter(None, cases.values()):
        e, c = key(employer), key(client)
        if quarter not in quarters or not e or len(c) < 2 or NOT_A_CLIENT.match(c) or AT_HOME.search(c) or e == c: continue
        q = quarters.index(quarter)
        names[e][employer] += n; names[c][client] += n
        counts[c][e][q] += n
        totals[q] += n
    # The usual spelling, preferably one that is not all capitals.
    display = lambda k: min(names[k].items(), key=lambda x: (x[0].isupper(), -x[1], x[0]))[0]
    clients = {}
    vendors = collections.defaultdict(lambda: [0] * len(quarters))
    for c in sorted(counts):
        by = sorted(counts[c].items(), key=lambda x: (-sum(x[1].values()), x[0]))
        for e, v in by:
            for q, n in v.items(): vendors[e][q] += n
        series = [sum(v[q] for _, v in by) for q in range(len(quarters))]
        if sum(series) >= MIN_POSITIONS: clients[c] = [display(c), series, [[e, sorted(v.items())] for e, v in by]]
    used = {e for _, _, vs in clients.values() for e, _ in vs}
    listed = {e: [display(e), vendors[e]] for e in sorted(vendors) if e in used or sum(vendors[e]) >= MIN_POSITIONS}
    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    with open(OUT, 'w') as f: json.dump({'quarters': quarters, 'totals': totals, 'clients': clients, 'vendors': listed}, f, separators=(',', ':'))
    print(dict(zip(quarters, totals)), len(clients), 'clients', len(listed), 'vendors', os.path.getsize(OUT), 'bytes')


if __name__ == '__main__':
    with tempfile.TemporaryDirectory() as temporary:
        main(int(sys.argv[1]), int(sys.argv[2]), sys.argv[3] if len(sys.argv) > 3 else temporary)
