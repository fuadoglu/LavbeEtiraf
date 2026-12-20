"""Build a closed list from existing public assets. Never stage the whole public tree."""
import hashlib
import json
from pathlib import Path
import re
import shutil

from isolated import ROOT

PUBLIC = ROOT / 'public'
GENERATED = ROOT / 'cloudflare/.generated'


def build(theme, staff_theme):
    destination = GENERATED / 'static'
    if destination.exists():
        shutil.rmtree(destination)
    manifest = json.loads((PUBLIC / 'build/manifest.json').read_text())
    entry = lambda key: '/build/' + manifest['resources/' + key]['file']
    assets = {'bulk': entry('js/bulk-plan.js'), 'staff': entry('css/staff.css'), 'css': [entry('css/app.css'), entry('css/lavbe.css')], 'js': entry('js/app.js')}
    assets['hand'] = {subset:entry('fonts/caveat-'+subset+'.woff2') for subset in ['latin','cyrillic']}
    files = ['sw.js', 'offline.html', 'offline-copy.json', 'favicon.ico']
    for directory in ['icons', 'build/assets']:
        for source in sorted((PUBLIC / directory).rglob('*')):
            if not source.is_file():
                continue
            if source.suffix not in {'.png', '.webp', '.svg', '.woff2', '.woff', '.js', '.css'}:
                continue
            if directory == 'icons' and source.suffix not in {'.png', '.svg'}:
                continue
            if directory == 'build/assets' and not re.fullmatch(r'[\w.-]+-[\w-]{8,}\.\w+', source.name, re.ASCII):
                continue
            files.append(str(source.relative_to(PUBLIC)))
    for name in files:
        source = PUBLIC / name
        if not source.resolve().is_relative_to(PUBLIC.resolve()) or source.is_symlink():
            raise ValueError('Unexpected asset link')
        target = destination / name
        target.parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(source, target)
    def palette(values):
        tokens = ';'.join('--theme-' + mode + '-' + key.replace('_', '-') + ':' + value
                      for mode, settings in values.items() for key, value in settings.items())
        return ':root{' + tokens + '}'
    css = '.brand-wordmark{--brand-logo-mask:url("/icons/lavbe-logo.svg");--brand-heart-mask:url("/icons/lavbe-heart.svg")}'
    for icon in sorted((destination / 'icons/lucide').glob('*.svg')):
        if not re.fullmatch('[a-z0-9-]+',icon.stem):
            raise ValueError("Invalid icon name")
        css += '.icon[data-icon="'+icon.stem+'"]{--icon-mask:url("/icons/lucide/'+icon.name+'")}'
    assets['art'] = {Path(k).stem: '/build/' + v['file'] for k, v in manifest.items()
                    if k.startswith('resources/images/category-art/') and k.endswith('.webp')}
    def stylesheet(name, values):
        source = palette(values) + css
        style = 'build/assets/' + name + '-' + hashlib.sha256(source.encode()).hexdigest()[:16] + '.css'
        (destination / style).write_text(source)
        return '/' + style

    # Each entry point owns its cascade. No positional lookup into the reader list.
    assets['staffCss'] = [stylesheet('staff-theme', staff_theme), entry('css/app.css'), assets['staff']]
    assets['css'].insert(0, stylesheet('theme', theme))
    bootstrap = (ROOT / 'cloudflare/scripts/reader-theme.js').read_bytes()
    script = 'build/assets/reader-theme-' + hashlib.sha256(bootstrap).hexdigest()[:16] + '.js'
    (destination / script).write_bytes(bootstrap)
    assets['bootstrap'] = '/' + script
    for url in [*assets['css'], *assets['staffCss'], *assets['hand'].values(), assets['js'], assets['bootstrap']]:
        if not (destination / url[1:]).is_file():
            raise RuntimeError('Missing versioned UI entry')
    (GENERATED / 'assets.json').write_text(json.dumps(assets))
