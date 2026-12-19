"""Offline checks for the shared-hosting archive boundary."""

import io
from pathlib import Path
import tarfile
from tempfile import TemporaryDirectory
import unittest

import build_release as release


class ReleaseTest(unittest.TestCase):
    def test_runtime_allowlist_excludes_local_and_build_files(self):
        for path in [".env", "auth.json", "storage/app/private/operator-notices.json",
                     "database/database.sqlite", "database/seeders/AzerbaijaniDemoConfessionSeeder.php",
                     "bootstrap/cache/packages.php", "public/hot", "public/upload.php", "tests/Test.php",
                     "scripts/check_local_release.py", "node_modules/package/app.js", "app/../private.php",
                     "app/.env.php", "resources/views/tests/stub.blade.php"]:
            self.assertFalse(release.runtime(path), path)
        for path in ["database/migrations/example.php", "resources/lang/az/topics.php",
                     "resources/views/home.blade.php", "public/.htaccess", "spec/subtopics.json"]:
            self.assertTrue(release.runtime(path), path)

    def test_packing_repeats_and_omits_cache_secrets_and_test_dependencies(self):
        with TemporaryDirectory() as tmp:
            root = Path(tmp)
            for name in ["artisan", "vendor/project/lib/LICENSE", "vendor/project/lib/tests/demo.php",
                         "vendor/project/lib/.env", "bootstrap/cache/config.php", "storage/framework/sessions/id"]:
                path = root / name
                path.parent.mkdir(parents=True, exist_ok=True)
                path.write_bytes(b"example")
            outputs = [root / "a.tar.gz", root / "b.tar.gz"]
            for output in outputs:
                release.package(root, {"artisan"}, output, 100)
            self.assertEqual(outputs[0].read_bytes(), outputs[1].read_bytes())
            with tarfile.open(outputs[0]) as archive:
                self.assertEqual([m.name for m in archive if m.isfile()], ["artisan", "vendor/project/lib/LICENSE"])
                for name in release.WRITABLE:
                    self.assertTrue(archive.getmember(name).isdir())

    def test_links_and_in_tree_destinations_are_rejected(self):
        with self.assertRaises(RuntimeError):
            release.build(release.ROOT / "public", True)
        symlink = tarfile.TarInfo("public/index.php")
        symlink.type = tarfile.SYMTYPE
        with self.assertRaises(RuntimeError):
            release.extract_file(io.BytesIO(), symlink, release.ROOT)
