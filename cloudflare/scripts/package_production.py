"""Stage the public Worker in a new private directory. Never contact a deployment API."""
import argparse
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import tempfile

WORKER = Path(__file__).resolve().parents[1]
CONTACT = '{{PRIVACY_EMAIL}}'


def require(condition, message):
    if not condition:
        raise ValueError(message)


def unique(pairs):
    fields = dict(pairs)
    require(len(fields) == len(pairs), 'Duplicate JSON property')
    return fields


def read(path):
    require(path.is_file() and not path.is_symlink(), 'Expected a regular JSON file')
    return json.loads(path.read_text(encoding='utf-8'), object_pairs_hook=unique)


def validate(config):
    """Allow only the template's public fields. Do not accept routes, custom build commands or secrets."""
    template = read(WORKER / 'wrangler.production.jsonc')
    del template['$schema']
    template['main'] = 'entry.ts'
    variables = config['vars']
    mode = variables['PRODUCTION_MODE']
    require(mode in ('public-v1', 'readonly-v1'), 'Invalid production mode')
    if mode == 'public-v1':
        template['triggers']['crons'] = ['* * * * *']
    require(variables['INDEXNOW_ENABLED'] in (('0', '1') if mode == 'public-v1' else ('0',)),
            'Invalid discovery setting')
    template['vars'].update({key: variables[key] for key in
                             ('OPERATOR_NAME', 'PRIVACY_EMAIL', 'PRODUCTION_MODE', 'INDEXNOW_ENABLED')})
    email = variables['PRIVACY_EMAIL']
    require(re.fullmatch(r'[^@\s{}]+@[^@\s{}]+\.[^@\s{}]+', email), 'Missing public contact')
    name = variables['OPERATOR_NAME']
    require(isinstance(name, str) and name.strip() and '@' not in name and not name.startswith('REPLACE_'),
            'Missing public operator')
    require(re.fullmatch('[0-9a-f]{32}', config['account_id']), 'Invalid account identifier')
    template['account_id'] = config['account_id']
    template['name'] = config['name']
    db = config['d1_databases'][0]
    for value in (config['name'], db['database_name']):
        require(re.fullmatch('[a-zA-Z0-9_-]+', value) and not value.startswith('REPLACE_'),
                'Missing Worker or database name')
    require(re.fullmatch('[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}', db['database_id']),
            'Invalid database identifier')
    template['d1_databases'][0].update({k: db[k] for k in ('database_name', 'database_id')})
    # Comparing serialized values also distinguishes false from 0.
    require(json.dumps(config, sort_keys=True) == json.dumps(template, sort_keys=True),
            'Unexpected production settings, bindings, asset paths or schedule')
    return email


def public_notices(source, contact):
    expected = {locale['code'] for locale in read(WORKER.parent / 'spec/catalog.json')['locales']}
    require(isinstance(source, dict) and set(source) == expected, 'Incorrect operator notice languages')
    notices = {}
    mailbox = re.compile(r'(?<![A-Za-z0-9_.+%-])' + re.escape(contact) + r'(?![A-Za-z0-9_-]|\.[A-Za-z0-9])')
    for locale, value in source.items():
        require(isinstance(value, str) and value.strip(), 'Missing operator notice')
        value = value.replace(CONTACT, contact)
        require('@' not in mailbox.sub('', value), 'Unexpected address in operator notice')
        notices[locale] = value
    return notices


def inputs():
    # Include Git source paths, never the private working state or an entire output directory.
    files = subprocess.check_output(['git', 'ls-files', '-z', '--', 'src', 'migrations', '../public/icons'],
                                    cwd=WORKER).decode().split('\0')
    sources = {name for name in files if name.startswith(('src/', 'migrations/'))}
    require('src/production.ts' in sources and any(s.startswith('migrations/') for s in sources),
            'Missing tracked production inputs')
    for source in sources:
        require(re.fullmatch(r'(?:src/[\w-]+\.tsx?|migrations/\d+_[\w-]+\.sql)', source),
                'Unexpected tracked source')
        yield source
    yield from ('package.json', 'tsconfig.json', '.generated/assets.json',
                '.generated/catalog.json', '.generated/fold.json', '.generated/legacy.json')
    manifest = read(WORKER.parent / 'public/build/manifest.json')
    assets = read(WORKER / '.generated/assets.json')
    static = {'sw.js', 'offline.html', 'offline-copy.json', 'favicon.ico'}
    static.update(name.removeprefix('../public/') for name in files
                  if name.startswith('../public/icons/') and name.endswith(('.png', '.svg')))
    for entry in manifest.values():
        name = entry['file']
        require(re.fullmatch(r'assets/[\w.-]+-[\w-]{8,}\.(?:woff2?|js|css|webp|svg|png)', name),
                'Unexpected Vite asset')
        static.add('build/' + name)
    for name in (assets['bootstrap'], assets['css'][0], assets['staffCss'][0]):
        require(re.fullmatch(r'/build/assets/(?:reader-theme|staff-theme|theme)-[a-f0-9]{16}\.(?:js|css)', name),
                'Unexpected theme asset')
        static.add(name[1:])
    for name in static:
        yield '.generated/static/' + name


def dry_run(output):
    # An empty home and an explicit environment isolate local Wrangler credentials.
    with tempfile.TemporaryDirectory() as home:
        env = {'HOME': home, 'PATH': os.environ['PATH'], 'CI': 'true',
               'WRANGLER_SEND_METRICS': 'false', 'WRANGLER_LOG_PATH': home}
        subprocess.run(['node_modules/.bin/wrangler', 'deploy', '--dry-run', '--minify',
                        '--config', 'wrangler.jsonc', '--outdir', 'dist'],
                       cwd=output, env=env, check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)


def package(config, notices, output, check=False):
    repo = WORKER.parent
    require(not config.resolve().is_relative_to(repo) and not output.resolve().is_relative_to(repo),
            'Config and output must be outside the repository')
    require(not notices.resolve().is_relative_to(repo) or notices.resolve() == WORKER / 'release/notices.json',
            'Use the public release notices or an external file')
    require(not output.is_symlink() and not output.exists(), 'Output must be a new directory')
    options = read(config)
    contact = validate(options)
    translations = public_notices(read(notices), contact)
    modules = WORKER / 'node_modules'
    require((modules / '.bin/wrangler').is_file(), 'Install locked Worker dependencies first')
    output.mkdir(mode=0o700)
    try:
        for item in inputs():
            source = WORKER / item
            require(source.resolve() == source and source.is_file(), 'Missing or linked release input')
            target = output / item
            target.parent.mkdir(parents=True, exist_ok=True)
            shutil.copyfile(source, target)
        entry = WORKER / 'release/entry.ts'
        require(entry.resolve() == entry and entry.is_file(), 'Missing production entry')
        shutil.copyfile(entry, output / 'entry.ts')
        (output / 'node_modules').symlink_to(modules, target_is_directory=True)
        for name, data in [('wrangler.jsonc', options), ('notices.json', translations)]:
            (output / name).write_text(json.dumps(data, ensure_ascii=False) + '\n', encoding='utf-8')
        if check:
            dry_run(output)
    except BaseException:
        shutil.rmtree(output)
        raise


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    for arg in ('config', 'notices', 'output'):
        parser.add_argument('--' + arg, type=Path, required=True)
    parser.add_argument('--dry-run', action='store_true', help='Also bundle the staged files offline with Wrangler.')
    args = parser.parse_args()
    try:
        package(args.config, args.notices, args.output, args.dry_run)
    except (ValueError, TypeError, KeyError, IndexError, OSError, subprocess.SubprocessError) as error:
        # Do not echo operator text, environment values, IDs or local paths.
        parser.error(str(error) if type(error) is ValueError else 'Check release inputs and local build tools')
    print('Private production package ready. Nothing was deployed.')


if __name__ == '__main__':
    main()
