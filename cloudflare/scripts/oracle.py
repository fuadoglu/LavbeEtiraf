"""Stream only a synthetic HTTP reference to local tests. Never persist session data."""
import json
import sys
from fixtures import DAY, discovery_stories, LOCALES, ROOT, reference, uid

rows = discovery_stories()
requests = []
def add(path, fields=None):
    requests.append(dict(id='case'+str(len(requests)), path=path, method='POST' if fields else 'GET',
                         fields=fields or {},compare=True))

add('/sitemap.xml')
for i,lang in enumerate(LOCALES):
    seg = lang['segment']
    base = '/'+seg
    for suffix in ['', '?page=1','?page=0','?page=2','?page=3','?sort=new','?sort=new&page=1&utm_source=test',
                   '?sort=weekly','?sort=popular','?sort=bad','?category=family&page=2',
                   '?page=1&page=2','?page=01','?page%5B%5D=1','/topics/family',
                   '/topics/family/mother','/topics/work','/confession/'+uid(i*13+1),'/search?q=private']:
        add(base+suffix)
    add(base+'/search', {'q':'cafe'})
    add(base+'/manifest.webmanifest')
    add('/sitemap-'+seg+'-1.xml')
for row in [r for r in rows if r['locale'] == 'en'][-6:]:
    add('/en/confession/'+row['public_id'])
add('/en/confession/'+uid(999))
# Append the anonymous GET matrix without altering the original 382 probes.
if len(requests) != 382 or len(LOCALES) != 17:
    raise RuntimeError("The existing HTTP comparison matrix changed.")
reader_routes = ["my", "my/device", "write", "supported", "search", "fiction", "fiction/family"] + [
    "legal/" + page for page in ("terms", "community", "privacy", "cookies",
                                  "illegal_content", "data_request", "operator")
]
for lang in LOCALES:
    for route in reader_routes:
        add("/" + lang["segment"] + "/" + route)
        requests[-1]["reader"] = route
for lang in LOCALES:
    for route in ("about", "contact", "editorial-policy"):
        add("/" + lang["segment"] + "/" + route)
        requests[-1]["reader"] = route
if len(requests) != 671 or len(set((r["method"], r["path"]) for r in requests)) != 671:
    raise RuntimeError("Incomplete or duplicate HTTP comparison probes.")

# Expand the same snapshot. The first 671 probes above retain their original
# ordering, including search rate limits and all anonymous UI comparisons.
full = '--full' in sys.argv
topics = json.loads((ROOT / 'spec/subtopics.json').read_text())
if len(topics) != 12 or sum(map(len, topics.values())) != 72:
    raise RuntimeError('Unexpected topic catalogue.')
seen = {r['path']: r for r in requests if r['method'] == 'GET'}
index = {}


def check(path, status):
    if path not in seen:
        add(path)
        seen[path] = requests[-1]
    seen[path]['required'] = status


for i, lang in enumerate(LOCALES):
    seg = lang['segment']
    base = '/' + seg
    group = [r for r in rows if r['locale'] == lang['code']]
    if len(group) != 19:
        raise RuntimeError('Incomplete public and private fixture set.')
    live = [r for r in group if r['status'] == 'public' and r['published_at'] == DAY]
    feeds = [base, base+'/topics/family', base+'/topics/family/mother']
    if len(live) != 13:
        raise RuntimeError('Unexpected approved story count.')
    index[seg] = feeds + [base+'/confession/'+r['public_id'] for r in live]
    for row in group:
        path = base+'/confession/'+row['public_id']
        check(path, 200 if row in live else 410 if row['status'] == 'deleted' else 404)
    check(base+'/confession/'+uid(999), 404)
    check(base+'/confession/'+uid(((i+1) % len(LOCALES))*13+1), 404)
    for path in (base+'/sitemap.xml', base+'/sitemap-1.xml', '/sitemap-'+seg+'-1.xml'):
        check(path, 200)
        seen[path]['shard'] = seg
    for path in (base+'/sitemap-0.xml', base+'/sitemap-2.xml', '/sitemap-'+seg+'-2.xml'):
        check(path, 404)
    for category, children in topics.items():
        path = base+'/topics/'+category
        for suffix in ('', '?sort=weekly', '?sort=popular'):
            check(path+suffix, 200)
        if full:
            for child in children:
                sub = path+'/'+child
                check(sub, 200 if sub in feeds else 404)
    check(base+'/topics/family/siblings', 404)
    check(base+'?category=family', 301)
    for path in feeds:
        for suffix in ('', '?sort=weekly', '?sort=popular', '?page=2',
                       '?sort=weekly&page=2', '?sort=popular&page=2'):
            check(path+suffix, 200)
        check(path+'?page=3', 404)
        check(path+'?sort=new', 301)
        check(path+'?sort=new&page=2', 301)
if len(requests) != len({(r['method'], r['path']) for r in requests}):
    raise RuntimeError('Duplicate HTTP comparison.')
if '--stream' in sys.argv:
    reference(requests, rows=rows, stream=True)
else:
    print(json.dumps(dict(rows=rows, requests=requests, index=index), ensure_ascii=False))
