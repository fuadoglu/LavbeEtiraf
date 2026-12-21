from isolated import laravel, ROOT
target = ROOT/'cloudflare/.generated/search.json'
target.write_text(laravel('cloudflare/scripts/reference.php', 'bench'))
import json; assert len(json.loads(target.read_text())) == 3
