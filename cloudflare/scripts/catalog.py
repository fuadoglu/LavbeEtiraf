from assets import build
from isolated import ROOT, laravel
from pathlib import Path
import json

target = ROOT/'cloudflare/.generated/catalog.json'
target.parent.mkdir(exist_ok=True)
data = json.loads(laravel('cloudflare/scripts/reference.php','catalog'))
assert len(data['languages']) == 17
for language in data['languages']:
    assert len(language['categories']) == 12
    assert sum(len(category['subtopics']) for category in language['categories'].values()) == 72
build(data["theme"])
assets = json.loads((target.parent/'assets.json').read_text())
for key,category in data["languages"][0]["categories"].items():
    for side in ("left", "right"):
        assert (target.parent/"static"/assets["art"][key+"-"+side][1:]).is_file()
    assert (target.parent/"static/icons/lucide"/(category["icon"]+".svg")).is_file()
target.write_text(json.dumps(data,ensure_ascii=False))
# Full Unicode case folding exceptions, including multi-character expansions.
chars = map(chr,range(0x110000))
(target.parent/'fold.json').write_text(json.dumps({c:c.casefold() for c in chars if c.casefold()!=c.lower()}))
