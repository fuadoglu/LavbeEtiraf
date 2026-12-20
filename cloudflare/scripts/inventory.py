"""Rebuild the route and implementation inventory from a clean checkout."""
from collections import Counter
import csv
import io
import json
import re
import sys
import subprocess
from fixtures import samples, reference
from isolated import ROOT, laravel, route_list

OUT = ROOT / 'docs/delivery/cloudflare'
families = {
    'root': 'LOC-01', 'topic.legacy': 'SEO-08', 'admin.': 'UI-01', 'storage.': 'BAS-01',
    'ads.txt': 'ADV-04', 'indexnow.': 'SEO-12', 'sitemap.': 'SEO-06', 'robots': 'SEO-09',
    'home': 'UI-02', 'topic.show': 'SEO-16', 'subtopic.': 'DISC-04', 'fiction': 'SEO-18',
    'confessions.public': 'SEO-01', 'confessions.ad-check': 'ADV-01', 'feed.': 'ADV-01',
    'external-consent.': 'ADV-10', 'reader-consent.': 'ADV-10', 'locale.': 'LOC-01',
    'search': 'SEARCH-01', 'legal.': 'UI-05', 'pwa.': 'PWA-02', 'reports.': 'MOD-02',
    'appeals.': 'MOD-02', 'confessions.comments.': 'UI-10', 'confessions.comment.': 'OWN-10',
    'confessions.continuations.': 'MOD-03', 'confessions.reviews': 'MOD-03',
    'confessions.device.forget': 'OWN-07', 'confessions.device': 'OWN-06',
    'confessions.withdraw': 'OWN-09', 'confessions.support': 'DISC-01',
    'confessions.': 'OWN-01', 'legacy.': 'OWN-02', 'my.': 'OWN-06', 'participation.': 'OWN-10',
    'moderation.profile': 'MOD-12', 'moderation.assignment': 'MOD-11', 'moderation.bulk.': 'MOD-09',
    'moderation.automation': 'AI-01', 'moderation.settings': 'ADV-04', 'moderation.growth': 'SEO-10',
    'moderation.grants': 'MOD-07', 'moderation.calendar': 'MOD-07', 'moderation.confessions.ads': 'ADV-05',
    'moderation.confessions.': 'MOD-07', 'moderation.mfa.': 'MOD-19', 'moderation.login': 'MOD-19',
    'moderation.reports': 'MOD-02', 'moderation.appeals': 'MOD-02', 'moderation.': 'MOD-01',
    'ready': 'OPS-01', 'scheduler-health': 'OPS-01', 'up': 'OPS-01',
}


def scope(route):
    mw = set(m.rsplit('\\', 1)[-1] for m in route['middleware'])
    if 'RequireModeratorAdmin' in mw:
        return 'admin'
    if 'RequireModeratorAccount' in mw:
        return 'staff'
    name = route['name'] or route['uri']
    if name in ('admin.preview', 'admin.placeholder') or name.startswith('storage.'):
        return 'framework/guarded'
    if name in ('confessions.revise', 'confessions.withdraw', 'confessions.republish',
                'confessions.status', 'confessions.reviews', 'confessions.comment.response',
                'confessions.continuations.store','participation.comment.withdraw','participation.comment.status'):
        return 'owner'
    return 'guest'


# PASS marks only the explicitly exercised slice. Source-side probes remain anonymous GET/POST.
reader_routes = {
    'probes.tsx': 'admin.preview admin.placeholder ready scheduler-health storage.local storage.local.upload up',
    'index.tsx': 'home topic.show subtopic.show',
    'staff-auth.tsx': 'moderation.login moderation.login.submit moderation.logout moderation.mfa.enroll moderation.mfa.confirm moderation.mfa.challenge moderation.mfa.verify',
    'staff-grants.tsx': 'moderation.setup moderation.setup.store moderation.grants moderation.grants.store moderation.grants.search moderation.grants.revoke',
    'staff-profile.tsx': 'moderation.profile moderation.profile.email moderation.profile.email.confirm moderation.profile.name moderation.profile.password',
    'staff.tsx': 'moderation.audit',
    'staff-participation.tsx': 'moderation.participation moderation.participation.decide',
    'staff-cases.tsx': 'moderation.reports moderation.reports.show moderation.reports.decide moderation.appeals moderation.appeals.show moderation.appeals.decide',
    'staff-write.tsx': 'moderation.confessions.create moderation.confessions.store moderation.calendar moderation.calendar.store moderation.calendar.cancel',
    'staff-bulk.tsx': 'moderation.bulk.create moderation.bulk.preview moderation.bulk.publish',
    'staff-automation.tsx': 'moderation.automation moderation.automation.rule moderation.automation.settings moderation.automation.draft moderation.automation.sample',
    'staff-settings.tsx': 'moderation.settings moderation.settings.update',
    'ads-check.tsx': 'confessions.ad-check feed.ad-check',
    'staff-growth.tsx': 'moderation.growth moderation.growth.import moderation.growth.evidence.export moderation.growth.evidence.preview moderation.growth.evidence.confirm',
    'staff-queue.tsx': 'moderation.queue moderation.queue.search moderation.assignment',
    'staff-stories.tsx': 'moderation.show moderation.subtopic moderation.decide moderation.confessions.ads',
    'locale.ts': 'root locale.select fiction',
    'sitemap.ts': 'sitemap.index sitemap.part sitemap.locale sitemap.locale.page',
    'discovery.ts': 'topic.legacy robots ads.txt indexnow.key',
    'pwa.ts': 'pwa.manifest',
    'detail.tsx': 'confessions.public',
    'search-page.tsx': 'search',
    'support.tsx': 'confessions.support confessions.supported',
    'device.tsx': 'my.index confessions.device confessions.device.forget confessions.status confessions.recovery.lookup confessions.recovery.form confessions.recovery confessions.withdraw confessions.republish confessions.reviews',
    'write.tsx': 'confessions.create confessions.store confessions.revise',
    'legal.tsx': 'legal.page',
    'appeal.tsx': 'appeals.create appeals.store',
    'transfer.tsx': 'legacy.start legacy.verify legacy.select legacy.confirm legacy.exit',
    'report.tsx': 'reports.create reports.legal.create reports.store',
    'consent.tsx': 'reader-consent.update external-consent.update external-consent.check',
    'comment.tsx': 'confessions.comments.create confessions.comments.store confessions.comments.reaction confessions.comment.response confessions.continuations.store participation.comment.status participation.comment.recovery.form participation.comment.recovery participation.comment.withdraw',
}
handlers = {name:src for src, names in reader_routes.items() for name in names.split()}
http_routes = set('home topic.show subtopic.show confessions.public search pwa.manifest sitemap.index sitemap.part sitemap.locale.page sitemap.locale topic.legacy robots ads.txt indexnow.key fiction my.index confessions.device confessions.create confessions.supported legal.page'.split())


def entries():
    raw = (ROOT / 'routes/web.php').read_text()
    routes = route_list()
    paths = ['bootstrap/app.php', 'routes/web.php', 'routes/console.php', 'spec/*.json',
             'database/migrations/*.php', 'app/Http/**/*.php', 'resources/views/**/*.blade.php',
             'public/**/*', 'resources/js/**/*', 'resources/lang/**/*']
    tracked = set(subprocess.check_output(['git','ls-files'],cwd=ROOT,text=True).splitlines())
    files = {pattern: sorted(p.relative_to(ROOT).as_posix() for p in ROOT.glob(pattern)
                             if p.is_file() and p.relative_to(ROOT).as_posix() in tracked)
             for pattern in paths}
    calls = []
    for directory in ['app','database','routes']:
        for p in sorted((ROOT/directory).rglob('*.php')):
            for n,line in enumerate(p.read_text().splitlines(),1):
                for method in re.findall(r'(DB::transaction|lockForUpdate|Cache::lock)\s*\(',line):
                    calls.append([p.relative_to(ROOT).as_posix(), n, method])
    cron = [re.split(r'\s+Next Due:', line)[0].rstrip(' .') for line in
            laravel('artisan','schedule:list','--no-ansi').splitlines() if 'lavbe:' in line]
    for route in routes:
        route['dynamic'] = '{' in route['uri']
        route['environment'] = 'local/testing' if route['name']=='admin.preview' else (
            'framework-config' if (route['name'] or '').startswith('storage.') else 'web')
    baseline = dict(definitions=dict(Counter(re.findall(r'Route::(get|post|match)\(',raw))),
                    runtime_routes=len(routes),routes=routes,files=files,schedule=cron,transactions=calls)
    yield 'inventory.json', json.dumps(baseline, ensure_ascii=False,indent=2)+'\n'
    stream = io.StringIO()
    writer = csv.writer(stream,lineterminator='\n')
    writer.writerow(['acceptance','method','path','name','role','probe','middleware','status','redirect','response',
                     'cookies','cache','seo','db_effect','handler','test_id','result'])
    ids = (ROOT/'docs/delivery/acceptance.md').read_text()
    probes=reference(samples(routes))
    for route in routes:
        name = route['name'] or route['uri']
        aid = next((v for k,v in families.items() if name.startswith(k)),None)
        if not aid or '| '+aid+' |' not in ids:
            raise ValueError(name)
        for method in route['method'].split('|'):
            if method=='HEAD':
                continue
            sample = probes[method+'-'+name]
            if sample['route'] != route['name']:
                raise ValueError((name,sample['route']))
            handler = handlers.get(name,'pending')
            coverage = ('PASS (17 manifests)' if name == 'pwa.manifest' else
                        'PASS (HTTP subset)' if name in http_routes else
                        'PASS (flow subset)' if name in handlers else 'NOT RUN')
            writer.writerow([aid,method,'/'+route['uri'].lstrip('/'),name,scope(route),'guest/no fields',
                             '|'.join(m.rsplit('\\',1)[-1] for m in route['middleware']),
                             *[sample[k] for k in ('status','redirect','response','cookies','cache','seo','db_effect')],handler,method+'-'+name,coverage])
    yield 'parity.csv', stream.getvalue()


if __name__ == '__main__':
    for name,body in entries():
        path=OUT/name
        if '--check' in sys.argv:
            if not path.exists() or path.read_text()!=body:
                raise SystemExit('Inventory drift: '+name)
        else:
            path.write_text(body)
        print(name,len(body.splitlines()))
