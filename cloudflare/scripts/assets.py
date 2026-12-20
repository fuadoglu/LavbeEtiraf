"""Build a closed list from existing public assets. Never stage the whole public tree."""
import hashlib
import json
from pathlib import Path
import re
import shutil

from isolated import ROOT

PUBLIC = ROOT / 'public'
GENERATED = ROOT / 'cloudflare/.generated'


def build(theme):
    destination = GENERATED / 'static'
    if destination.exists():
        shutil.rmtree(destination)
    manifest = json.loads((PUBLIC / 'build/manifest.json').read_text())
    entry = lambda key: '/build/' + manifest['resources/' + key]['file']
    assets = {'css': [entry('css/app.css'), entry('css/lavbe.css')], 'js': entry('js/app.js')}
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
    tokens = ';'.join('--theme-' + mode + '-' + key.replace('_', '-') + ':' + value
                      for mode, settings in theme.items() for key, value in settings.items())
    css = ':root{' + tokens + '}'
    style = 'build/assets/theme-' + hashlib.sha256(css.encode()).hexdigest()[:16] + '.css'
    (destination / style).write_text(css)
    assets['css'].insert(0, '/' + style)
    for url in [*assets['css'], assets['js']]:
        if not (destination / url[1:]).is_file():
            raise RuntimeError('Missing versioned UI entry')
    (GENERATED / 'assets.json').write_text(json.dumps(assets))
