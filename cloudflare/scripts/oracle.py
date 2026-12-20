"""Stream only a synthetic HTTP reference to local tests. Never persist session data."""
import json
from fixtures import stories, LOCALES, reference, uid

rows = stories()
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
for row in rows[-6:]:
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
if len(requests) != 620 or len(set((r["method"], r["path"]) for r in requests)) != 620:
    raise RuntimeError("Incomplete or duplicate HTTP comparison probes.")
answers = reference(requests)
for request in requests:
    answer = answers[request['id']]
    request['expected'] = {k:answer[k] for k in ['status','robots','location','response','body','cache']}
print(json.dumps(dict(rows=rows, requests=requests),ensure_ascii=False))
