"""Run the private reader SQL against disposable, fully migrated SQLite databases."""
from pathlib import Path
import sqlite3
import subprocess
import sys
import unittest

from fixtures import DAY, LOCALES, stories

WORKER = Path(__file__).resolve().parents[1]


class PrivateReaderFixture(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        subprocess.run([sys.executable, '-B', 'scripts/private-reader-fixture.py'],
                       cwd=WORKER, check=True)
        cls.sql = (WORKER / '.generated/private-reader.sql').read_text(encoding='utf-8')
        cls.lines = cls.sql.splitlines()

    def setUp(self):
        self.db = sqlite3.connect(':memory:')
        self.addCleanup(self.db.close)
        self.db.execute('PRAGMA foreign_keys=ON')
        for migration in sorted((WORKER / 'migrations').glob('*.sql')):
            self.db.executescript(migration.read_text(encoding='utf-8'))

    def test_only_published_synthetic_rows_are_available(self):
        self.db.executescript(self.sql)
        expected = [(r['public_id'], r['locale'], r['title'], r['body']) for r in stories()
                    if r['status'] == 'public' and r['published_at'] == DAY]
        rows = self.db.execute(
            "SELECT public_id,locale,title,body FROM stories WHERE status='public' "
            "AND approved=1 AND ever_public=1 AND deleted_at IS NULL AND published_at=? "
            "AND length(content_hash)=64 ORDER BY id", (DAY,))
        self.assertEqual(rows.fetchall(), expected)
        self.assertEqual(dict(self.db.execute('SELECT locale,count(*) FROM stories GROUP BY locale')),
                         {lang['code']: 13 for lang in LOCALES})
        self.assertEqual(self.db.execute(
            "SELECT count(*) FROM terms WHERE terms MATCH 'istanbul'").fetchone(), (221,))
        self.assertEqual(self.db.execute('SELECT * FROM lavbe_rehearsal').fetchall(),
                         [('private-reader-v1',)])
        self.assertEqual(self.db.execute('PRAGMA foreign_key_check').fetchall(), [])

    def test_reexecution_cannot_duplicate_rows_or_overwrite_the_marker(self):
        self.db.executescript(self.sql)
        before = self.db.total_changes
        with self.assertRaises(sqlite3.IntegrityError):
            self.db.executescript(self.sql)
        self.assertEqual(self.db.total_changes, before)

    def test_occupied_database_is_rejected_before_schema_changes(self):
        self.db.execute('INSERT INTO job_clock (singleton,tick) VALUES (1,1)')
        with self.assertRaises(sqlite3.IntegrityError):
            self.db.executescript(self.sql)
        self.assertEqual(self.db.execute('SELECT count(*) FROM stories').fetchone(), (0,))
        self.assertIsNone(self.db.execute(
            "SELECT 1 FROM sqlite_master WHERE name='lavbe_rehearsal'").fetchone())

    def test_partial_load_cannot_be_marked_ready(self):
        for line in self.lines[:-2]:
            self.db.execute(line)
        with self.assertRaises(sqlite3.IntegrityError):
            self.db.execute(self.lines[-1])
        self.assertIsNone(self.db.execute('SELECT * FROM lavbe_rehearsal').fetchone())


if __name__ == '__main__':
    unittest.main()
