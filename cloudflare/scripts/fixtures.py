"""Deterministic, fictional test catalog shared between both runtimes."""
import json
import re
import subprocess
from isolated import ROOT, ENV

CATALOG = json.loads((ROOT/'spec/catalog.json').read_text())
LOCALES = CATALOG['locales']
DAY = '2026-12-15 10:00:00'


def uid(n):
    return f'00000000-0000-4000-8000-{n:012d}'


def stories():
    rows = []
    for lang in LOCALES:
        for i in range(13):
            n = len(rows)+1
            rows.append(dict(locale=lang['code'],category_key='family',status='public',
                             public_id=uid(n),author_alias=f'Lavbe #{n:08X}',subtopic='mother',
                             title=f"{lang['native']} · {i+1} <&>", body=f"Fixture {i+1} — café İstanbul 日本語 한국어 😊",
                             published_at=DAY))
    for status in ['unpublished','rejected','hidden','withdrawn','deleted','future']:
        n = len(rows)+1
        rows.append(dict(rows[0],public_id=uid(n),author_alias=f'Lavbe #{n:08X}',
                         status={'future':'public','rejected':'unpublished'}.get(status,status),
                         review={'unpublished':'pending','rejected':'rejected'}.get(status),
                         ever_public=status in ['withdrawn','hidden','deleted'],
                         title='Not public '+status,body='Private fixture '+status,
                         published_at='2028-02-01 09:00:00' if status=='future' else None))
    return rows


def discovery_stories():
    """Use the original stable IDs and exercise all non-public states in every locale."""
    rows = stories()
    statuses = rows[-6:]
    for lang in LOCALES[1:]:
        for row in statuses:
            n = len(rows) + 1
            rows.append(dict(row, locale=lang['code'], public_id=uid(n),
                             author_alias=f'Lavbe #{n:08X}'))
    return rows


def samples(routes):
    az = next(row for row in stories() if row['locale']=='az')
    for r in routes:
        name = r['name'] or r['uri']
        params = dict(category='family',locale='az',key='sample-test-key',
                      subtopic='mother',publisher='about',page='terms' if name=='legal.page' else '1',
                      channel='community',path='not-present',kind='confession',
                      type='comment' if name.startswith('moderation.') else 'confession',
                      publicId=az['public_id'],targetPublicId=az['public_id'],commentPublicId=uid(999))
        path = re.sub(r'{(\w+)\??}',lambda m:params.get(m[1],'1'),r['uri'])
        for method in r['method'].split('|'):
            if method != 'HEAD':
                yield dict(id=method+'-'+name,path='/'+path.lstrip('/'),method=method)


def reference(requests, rows=None, *, stream=False):
    if (ROOT/'.env').exists() or (ROOT/'.env.testing').exists():
        raise RuntimeError('Use a clean checkout')
    data=json.dumps(dict(stories=stories() if rows is None else rows,requests=list(requests)))
    if stream:
        # The runner reads one redacted UTF-8 JSON line at a time. Do not collect
        # responses in a pipe here or include PHP diagnostics in the CI report.
        subprocess.run(['php', 'cloudflare/scripts/reference.php', 'stream'], env=ENV, cwd=ROOT,
                       text=True, input=data, stderr=subprocess.DEVNULL, timeout=420, check=True)
        return
    result=subprocess.run(['php','cloudflare/scripts/reference.php'],env=ENV,cwd=ROOT,
                          text=True,input=data,stdout=subprocess.PIPE,timeout=180,check=True)
    return json.loads(result.stdout)
