"""Prepare a synthetic SQL file locally. No credentials, database or network input."""
from collections import Counter
from contextlib import closing
import json
import os
from pathlib import Path
import sqlite3
import subprocess
from tempfile import NamedTemporaryFile

from fixtures import DAY, LOCALES, stories, uid

WORKER = Path(__file__).resolve().parents[1]
TARGET = WORKER / '.generated/private-reader.sql'

# Use the same folding, content hashes, columns and approval flags as the SSR tests.
NORMALIZE = """
import { readFileSync } from 'node:fs';
import { insert, values } from './tests/lab.ts';
const rows = JSON.parse(readFileSync(0, 'utf8'));
process.stdout.write(JSON.stringify([insert, rows.map(values)]));
"""


def sql():
    rows = [r for r in stories() if r['status'] == 'public' and r['published_at'] == DAY]
    expected = {lang['code']: 13 for lang in LOCALES}
    if (len(expected) != 17 or Counter(r['locale'] for r in rows) != expected
            or any(r['public_id'] != uid(i) for i, r in enumerate(rows, 1))):
        raise ValueError('Unexpected synthetic reader fixture')

    insert, values = json.loads(subprocess.check_output(
        ['node_modules/.bin/tsx', '--eval', NORMALIZE], cwd=WORKER,
        input=json.dumps(rows), text=True, env={'PATH': os.environ['PATH']}, timeout=90))
    if len(values) != len(rows):
        raise ValueError('Incomplete synthetic reader fixture')

    # On a populated target this deliberately violates NOT NULL before creating
    # any schema objects. Missing Worker tables/columns also abort the import.
    yield ('INSERT INTO stories (public_id,visibility_version) SELECT NULL,NULL '
           'WHERE EXISTS (SELECT 1 FROM stories) OR EXISTS (SELECT 1 FROM staff_users) '
           'OR EXISTS (SELECT 1 FROM job_clock);')
    yield ("CREATE TABLE lavbe_rehearsal (purpose TEXT PRIMARY KEY NOT NULL "
           "CHECK(purpose='private-reader-v1'));")
    # Quote the fixture with SQLite rather than interpolating strings ourselves.
    columns, parameters = insert.split(' VALUES ')
    with closing(sqlite3.connect(':memory:')) as db:
        quote = 'SELECT ' + ','.join(['quote(?)'] * parameters.count('?'))
        for row in values:
            literals = db.execute(quote, row).fetchone()
            yield f"{columns} VALUES ({','.join(literals)});"
    # A partial import must never make the reader available.
    yield ('INSERT INTO lavbe_rehearsal (purpose) SELECT CASE WHEN '
           f"COUNT(*)={len(rows)} THEN 'private-reader-v1' END FROM stories;")


if __name__ == '__main__':
    payload = '\n'.join(sql()) + '\n'
    with NamedTemporaryFile('w', encoding='utf-8', dir=TARGET.parent, delete=False) as temp:
        temp.write(payload)
    Path(temp.name).replace(TARGET)
