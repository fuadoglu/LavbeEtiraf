"""Fast A8 harness invariants. The full Laravel runs are separate and opt-in."""
import os
from pathlib import Path
import shutil
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

import seo_bench


class SeoBenchTest(unittest.TestCase):
    def test_does_not_inherit_dotenv_or_provider_settings(self):
        with TemporaryDirectory(prefix="lavbe-seo-") as directory:
            work = Path(directory).resolve()
            with patch.dict(os.environ, {
                "DB_CONNECTION": "mysql", "DB_URL": "unsafe", "SEARCH_CONSOLE_AUTOMATION": "true",
                "APP_CONFIG_CACHE": "/outside", "INDEXNOW_KEY": "synthetic", "APP_ENV": "production",
            }):
                env = seo_bench.isolated(work)
            self.assertEqual(env["DB_CONNECTION"], "sqlite")
            self.assertEqual(env["DB_DATABASE"], str(work / "bench.sqlite"))
            self.assertEqual(env["APP_CONFIG_CACHE"], str(work / "config.php"))
            self.assertEqual(env["APP_ENV"], "testing")
            self.assertFalse(env["DB_URL"])
            self.assertNotIn("SEARCH_CONSOLE_AUTOMATION", env)
            self.assertNotIn("INDEXNOW_KEY", env)
            with self.assertRaises(FileExistsError):
                seo_bench.isolated(work)

    @unittest.skipUnless(shutil.which("php"), "PHP CLI required")
    def test_php_refuses_ambient_database_hosts_and_environment_files_before_boot(self):
        with TemporaryDirectory(prefix="lavbe-seo-") as directory:
            work = Path(directory).resolve()
            env = seo_bench.isolated(work)
            for key, value in (
                ("APP_ENV", "production"), ("DB_CONNECTION", "mysql"),
                ("DB_URL", "unsafe"), ("DB_DATABASE", ":memory:"),
                ("APP_URL", "https://outside.invalid"), ("APP_CONFIG_CACHE", "/outside"),
            ):
                with self.subTest(key=key), self.assertRaisesRegex(RuntimeError, "isolation|isolated"):
                    seo_bench.worker(work, {**env, key: value}, "catalogue", 1000, 2)
            (work / ".env.testing").touch()
            with self.assertRaisesRegex(RuntimeError, "isolated"):
                seo_bench.worker(work, env, "catalogue", 1000, 2)

    def test_growth_is_a_per_page_maximum_and_smoke_is_not_a_pass(self):
        small = {"pages": {"home": {"sql_max": 3}, "detail": {"sql_max": 9}}}
        large = {"pages": {"home": {"sql_max": 4}, "detail": {"sql_max": 8}}}
        self.assertIsNone(seo_bench.growth([small]))
        self.assertEqual(seo_bench.growth([small, large]), ["home"])
        self.assertEqual(seo_bench.growth([small, small]), [])
        with self.assertRaisesRegex(RuntimeError, "Incompatible"):
            seo_bench.growth([small, {"pages": {}}])
