from assets import build
from isolated import ROOT, laravel
from pathlib import Path
import json
import re

def shape(value):
    """Preserve localized keys, substitution tokens and plural arms without copying text."""
    if isinstance(value, str):
        if not value.strip():
            raise ValueError("Empty reader label")
        return [sorted(re.findall(r"(?<![a-zA-Z0-9]):[a-zA-Z_]+|[{]n[}]", arm)) for arm in value.split("|")]
    if isinstance(value, dict):
        return {key:shape(field) for key, field in value.items()}
    if isinstance(value,list):
        return [shape(field) for field in value]
    return type(value).__name__


target = ROOT/'cloudflare/.generated/catalog.json'
target.parent.mkdir(exist_ok=True)
data = json.loads(laravel('cloudflare/scripts/reference.php','catalog'))
assert len(data['languages']) == 17
for language in data['languages']:
    for key in data["languages"][0]:
        if key=="terms":
            # Local dictionaries have a variable number of examples per subtopic.
            expected = language["categories"]
            assert set(language[key]) == set(expected)
            for category, terms in language[key].items():
                assert set(terms) == set(expected[category]["subtopics"])
                assert all(isinstance(items,list) and items and all(isinstance(item,str) and item.strip() for item in items) for items in terms.values())
        elif key=="legal" or key=="legalPage":
            # Section counts can vary across locales. Each section still needs title and text.
            shape(language[key])
        elif shape(language[key]) != shape(data["languages"][0][key]):
            raise ValueError(f"Reader catalog mismatch: {language['code']}.{key}")
    if language.keys()!=data["languages"][0].keys():
        raise ValueError("Missing reader catalog group")
    assert len(language['categories']) == 12
    assert sum(len(category['subtopics']) for category in language['categories'].values()) == 72
hour,minute=map(int,data["readCleanup"].split(":"))
# One trigger drives the twelve commands. Reader cleanup is dispatched by
# its time in the catalog, which need not equal the external cron expression.
assert 0 <= hour < 24 and 0 <= minute < 60
assert '"* * * * *"' in (ROOT/'cloudflare/wrangler.jsonc').read_text()
build(data["theme"], data["staffTheme"])
assets = json.loads((target.parent/'assets.json').read_text())
for key,category in data["languages"][0]["categories"].items():
    for side in ("left", "right"):
        assert (target.parent/"static"/assets["art"][key+"-"+side][1:]).is_file()
    assert (target.parent/"static/icons/lucide"/(category["icon"]+".svg")).is_file()
target.write_text(json.dumps(data,ensure_ascii=False))
# Full Unicode case folding exceptions, including multi-character expansions.
chars = map(chr,range(0x110000))
(target.parent/'fold.json').write_text(json.dumps({c:c.casefold() for c in chars if c.casefold()!=c.lower()}))

# Archived public route checks are data, never routing rules or clickable links.
import csv
from urllib.parse import urlsplit

with (ROOT/'docs/delivery/cloudflare/legacy-urls.csv').open(encoding='utf-8',newline='') as stream:
    checks = list(csv.DictReader(stream))
assert len({r['old_url'] for r in checks}) == len(checks)
for row in checks:
    assert all(not v or v.lstrip()[:1] not in ('+', '-', '=', '@') for v in row.values())
    for key in ('old_url','initial_location','target_url','final_canonical','google_canonical'):
        if not row[key]:
            continue
        u=urlsplit(row[key])
        hosts={'lavbe.com','www.lavbe.com','mail.lavbe.com'}
        if key == 'google_canonical':
            hosts.update({'lavbe.fuadoglu.com','www.lavbe.fuadoglu.com'})
        assert u.netloc in hosts and u.scheme in {'http','https'} and not u.fragment
        assert re.fullmatch(r'/[a-z./-]*',u.path) and u.query in ('','category=family','sort=new','page=1')
(target.parent/'legacy.json').write_text(json.dumps(checks,ensure_ascii=False))
