"""Exercise the staging boundary with synthetic bindings. No account or deployment access."""
import copy
import json
from pathlib import Path
import subprocess
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

import package_production as production


def write(path, value):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(value) if isinstance(value, dict) else value, encoding='utf-8')


class ProductionPackage(unittest.TestCase):
    def setUp(self):
        temp = TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        root = Path(temp.name).resolve()
        self.config = root / 'local-config.json'
        self.output = root / 'private'
        self.worker = root / 'app/cloudflare'
        self.notices = self.worker / 'release/notices.json'
        self.settings = production.read(production.WORKER / 'release/wrangler.example.json')
        self.settings.update(name='fixture', account_id='1' * 32)
        self.settings['d1_databases'][0].update(database_name='example', database_id='00000000-0000-4000-8000-000000000000')
        self.settings['vars'].update(OPERATOR_NAME='Fixture', PRIVACY_EMAIL='contact@example.invalid')
        write(self.config, self.settings)
        write(self.worker / 'wrangler.production.jsonc', production.read(production.WORKER / 'wrangler.production.jsonc'))
        catalog = production.read(production.WORKER.parent / 'spec/catalog.json')
        write(self.worker.parent / 'spec/catalog.json', catalog)
        self.translations = {item['code']: 'Fixture {{PRIVACY_EMAIL}}' for item in catalog['locales']}
        write(self.notices, self.translations)
        self.start(production, 'WORKER', self.worker)
        self.start(subprocess, 'check_output',
                   return_value=b'src/production.ts\0migrations/0001_fixture.sql\0../public/icons/test.svg\0')
        write(self.worker.parent / 'public/build/manifest.json', {'app': {'file': 'assets/app-00000000.js'}})
        write(self.worker / '.generated/assets.json', {
            'bootstrap': '/build/assets/reader-theme-0000000000000000.js',
            'css': ['/build/assets/theme-0000000000000000.css'],
            'staffCss': ['/build/assets/staff-theme-0000000000000000.css'],
        })
        for item in [*production.inputs(), 'release/entry.ts', 'node_modules/.bin/wrangler',
                     '.generated/static/.env', 'src/private.env', '.generated/static/icons/private.svg',
                     '.generated/private.sql', 'migrations/private.env', '.dev.vars']:
            if not (self.worker / item).exists():
                write(self.worker / item, 'fixture')

    def start(self, obj, key, *args, **kwargs):
        mock = patch.object(obj, key, *args, **kwargs)
        self.addCleanup(mock.stop)
        return mock.start()

    def stage(self):
        production.package(self.config, self.notices, self.output)

    def test_private_package_copies_only_release_inputs(self):
        self.stage()
        self.assertEqual(self.output.stat().st_mode & 0o777, 0o700)
        self.assertEqual((self.output / 'node_modules').resolve(), self.worker / 'node_modules')
        self.assertEqual(production.read(self.output / 'wrangler.jsonc'), self.settings)
        self.assertEqual(set(production.read(self.output / 'notices.json').values()), {'Fixture contact@example.invalid'})
        self.assertTrue((self.output / '.generated/legacy.json').is_file())
        self.assertEqual({str(p.relative_to(self.output)) for p in self.output.rglob('*') if p.is_file()},
                         {*production.inputs(), 'entry.ts', 'wrangler.jsonc', 'notices.json'})
        write(self.output / 'sentinel', 'keep')
        with self.assertRaises(ValueError):
            self.stage()
        self.assertEqual((self.output / 'sentinel').read_text(), 'keep')

    def test_private_fields_extra_bindings_paths_and_wrong_schedule_fail(self):
        for update in ({'vars': {**self.settings['vars'], 'APP_KEY': 'forbidden'}},
                       {'main': 'src/index.tsx'}, {'workers_dev': True}, {'preview_urls': 0},
                       {'triggers': {'crons': []}}, {'build': {'command': 'unsafe'}},
                       {'assets': {**self.settings['assets'], 'directory': '..'}},
                       {'d1_databases': self.settings['d1_databases'] * 2}):
            with self.subTest(field=next(iter(update))), self.assertRaises(ValueError):
                production.validate({**self.settings, **update})
        readonly = copy.deepcopy(self.settings)
        readonly['vars']['PRODUCTION_MODE'] = 'readonly-v1'
        with self.assertRaises(ValueError):
            production.validate(readonly)
        readonly['triggers']['crons'] = []
        production.validate(readonly)
        readonly['vars']['INDEXNOW_ENABLED'] = '1'
        with self.assertRaises(ValueError):
            production.validate(readonly)

    def test_contact_and_language_guards(self):
        for value in (' ', 'unknown@example.invalid', 'extra+{{PRIVACY_EMAIL}}', '{{PRIVACY_EMAIL}}.invalid'):
            write(self.notices, {**self.translations, 'az': value})
            with self.assertRaises(ValueError):
                self.stage()
        del self.translations['az']
        write(self.notices, self.translations)
        with self.assertRaises(ValueError):
            self.stage()
        self.assertFalse(self.output.exists())

    def test_output_must_be_external_and_no_symlinks_or_partial_packages(self):
        with self.assertRaises(ValueError):
            production.package(self.config, self.notices, self.worker / 'output')
        with self.assertRaises(ValueError):
            production.package(self.worker / 'wrangler.production.jsonc', self.notices, self.output)
        source = self.worker / '.generated/static/sw.js'
        source.unlink()
        source.symlink_to(self.config)
        with self.assertRaises(ValueError):
            self.stage()
        self.assertFalse(self.output.exists())

    def test_dry_run_is_local_and_does_not_inherit_credentials(self):
        invoke = self.start(subprocess, 'run')
        production.package(self.config, self.notices, self.output, check=True)
        invoke.assert_called_once()
        self.assertIn('--dry-run', invoke.call_args.args[0])
        self.assertEqual(invoke.call_args.kwargs['cwd'], self.output)
        self.assertEqual(set(invoke.call_args.kwargs['env']),
                         {'HOME', 'PATH', 'CI', 'WRANGLER_SEND_METRICS', 'WRANGLER_LOG_PATH'})


if __name__ == '__main__':
    unittest.main()
