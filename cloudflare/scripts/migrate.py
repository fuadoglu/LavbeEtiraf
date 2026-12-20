"""Read-only source schema inspection and synthetic transfer drill. No remote input."""

import argparse
import base64
import hashlib
import json
import os
import subprocess
import sys
import time

from isolated import ENV, ROOT
from schema import columns, ddl, ident, primary, tab

sys.path.insert(0, str(ROOT / "scripts"))
from check_local_release import isolated_mariadb

HERE = ROOT / "cloudflare"


class Sandbox:
    def __init__(self, work, socket):
        if (
            not socket.is_socket()
            or socket.parent != work
            or not work.name.startswith("lavbe-drill-")
        ):
            raise RuntimeError("Temporary socket required")
        self.client = [
            "mariadb",
            "--no-defaults",
            "--socket=" + str(socket),
            "-uroot",
            "--default-character-set=utf8mb4",
            "-BN",
            "--raw",
        ]
        self.env = dict(
            ENV,
            DB_CONNECTION="mysql",
            DB_DATABASE="trial",
            DB_SOCKET=str(socket),
            DB_USERNAME="root",
            DB_PASSWORD="",
            MODERATOR_MFA_KEY=base64.b64encode(os.urandom(32)).decode(),
            APP_CONFIG_CACHE=str(work / "config.php"),
        )
        self.sql(
            "CREATE DATABASE trial CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci",
            False,
        )
        self.artisan("migrate", "--force")

    def artisan(self, *args):
        subprocess.run(
            ["php", "artisan", *args],
            cwd=ROOT,
            env=self.env,
            stdout=subprocess.PIPE,
            check=True,
            timeout=90,
        )

    def sql(self, sql, selected=True):
        stmt = (
            "SET time_zone='+00:00'; SET sql_mode='ANSI_QUOTES,STRICT_ALL_TABLES'; "
            + sql
        )
        response = subprocess.run(
            self.client + (["trial"] if selected else []),
            input=stmt,
            encoding="utf8",
            env=self.env,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            timeout=90,
        )
        if response.returncode:
            raise RuntimeError("Synthetic SQL failed; suppressed query and payload")
        return response.stdout

    def inspect(self, table, fields, order):
        cols = fields.split()
        query = (
            "SELECT JSON_ARRAY(" + ",".join(cols) + ") FROM information_schema." + table
        )
        scope = (
            "CONSTRAINT_SCHEMA"
            if table in ("REFERENTIAL_CONSTRAINTS", "CHECK_CONSTRAINTS")
            else "TABLE_SCHEMA"
        )
        rows = self.sql(query + " WHERE " + scope + "=DATABASE() ORDER BY " + order)
        return [json.loads(row) for row in rows.split("\n") if row]

    def schema(self):
        result = {}
        for (
            table,
            name,
            dtype,
            kind,
            nullable,
            default,
            extra,
            collation,
        ) in self.inspect(
            "COLUMNS",
            "TABLE_NAME COLUMN_NAME DATA_TYPE COLUMN_TYPE IS_NULLABLE COLUMN_DEFAULT EXTRA COLLATION_NAME",
            "TABLE_NAME,ORDINAL_POSITION",
        ):
            item = result.setdefault(
                table, dict(columns={}, keys={}, foreign=[], checks=[])
            )
            dest = (
                "TEXT"
                if dtype in ("bigint", "decimal", "numeric")
                else (
                    "INTEGER"
                    if dtype.endswith("int")
                    else "REAL"
                    if dtype in ("double", "float")
                    else "BLOB"
                    if "binary" in dtype or "blob" in dtype
                    else "TEXT"
                )
            )
            item["columns"][name] = dict(
                source=kind,
                target=dest,
                nullable=nullable == "YES",
                default=default,
                extra=extra,
                collation=collation,
            )
        for table, name, unique, column, length in self.inspect(
            "STATISTICS",
            "TABLE_NAME INDEX_NAME NON_UNIQUE COLUMN_NAME SUB_PART",
            "TABLE_NAME,INDEX_NAME,SEQ_IN_INDEX",
        ):
            index = result[table]["keys"].setdefault(
                name, dict(unique=not unique, columns=[])
            )
            if length is not None:
                raise RuntimeError("Prefix index needs explicit mapping")
            index["columns"].append(column)
        for table, name, local, other, remote in self.inspect(
            "KEY_COLUMN_USAGE",
            "TABLE_NAME CONSTRAINT_NAME COLUMN_NAME REFERENCED_TABLE_NAME REFERENCED_COLUMN_NAME",
            "TABLE_NAME,CONSTRAINT_NAME,ORDINAL_POSITION",
        ):
            if other:
                result[table]["foreign"].append(
                    dict(key=name, local=local, table=other, column=remote)
                )
        for table, key, update, delete in self.inspect(
            "REFERENTIAL_CONSTRAINTS",
            "TABLE_NAME CONSTRAINT_NAME UPDATE_RULE DELETE_RULE",
            "TABLE_NAME,CONSTRAINT_NAME",
        ):
            for edge in result[table]["foreign"]:
                if edge["key"] == key:
                    edge.update(update=update, delete=delete)
        for table, clause in self.inspect(
            "CHECK_CONSTRAINTS", "TABLE_NAME CHECK_CLAUSE", "TABLE_NAME,CONSTRAINT_NAME"
        ):
            result[table]["checks"].append(clause)
        return result

    def fetch(self, name, table):
        fields = []
        for key, c in table["columns"].items():
            col = ident(key)
            fields.append("CAST(" + col + " AS CHAR)" if c["target"] == "TEXT" else col)
        rows = self.sql(
            "SELECT JSON_ARRAY("
            + ",".join(fields)
            + ") FROM "
            + ident(name)
            + " ORDER BY "
            + columns(primary(table))
        )
        return [
            dict(zip(table["columns"], json.loads(row), strict=True))
            for row in rows.split("\n")
            if row
        ]

    def seed(self, verify=None):
        return subprocess.run(
            ["php", "cloudflare/scripts/seed.php", "verify" if verify else "seed"],
            cwd=ROOT,
            env=self.env,
            text=True,
            input=json.dumps(verify),
            stdout=subprocess.PIPE,
            timeout=20,
            check=True,
        ).stdout

    def reverse(self, back, schema):
        def literal(value):
            if value is None:
                return "NULL"
            return "CONVERT(X'" + str(value).encode().hex() + "' USING utf8mb4)"

        def insert(table, row):
            if set(row) != set(schema[table]["columns"]):
                raise ValueError("Unknown column")
            return (
                "INSERT INTO "
                + ident(table)
                + " ("
                + columns(row)
                + ") VALUES ("
                + ",".join(map(literal, row.values()))
                + ");"
            )

        story = back["confessions"]
        revision = back["confession_revisions"]
        if (
            story["public_revision_id"] != revision["id"]
            or revision["confession_id"] != story["id"]
        ):
            raise ValueError("Inconsistent revision")
        existing = [row in self.fetch(name, schema[name]) for name, row in back.items()]
        if all(existing):
            return
        if any(existing):
            raise ValueError("Partial previous import")
        if back["confession_ownerships"]["confession_id"] != story["id"]:
            raise ValueError("Invalid ownership")
        self.sql(
            "BEGIN;"
            + insert("confessions", dict(story, public_revision_id=None))
            + insert("confession_revisions", revision)
            + insert("confession_ownerships", back["confession_ownerships"])
            + "UPDATE confessions SET public_revision_id="
            + literal(revision["id"])
            + " WHERE id="
            + literal(story["id"])
            + ";COMMIT;"
        )
        for name, row in back.items():
            if row not in self.fetch(name, schema[name]):
                raise RuntimeError("Reverse sync mismatch")


def compact(row):
    return json.dumps(row, sort_keys=True, ensure_ascii=False, separators=(",", ":"))


def checksum(rows):
    return hashlib.sha256(compact(sorted(map(compact, rows))).encode()).hexdigest()


def actions(schema, previous, latest):
    for name, table in schema.items():
        keys = primary(table)

        def by_key(rows):
            return {tuple(r[k] for k in keys): r for r in rows}

        before, after = by_key(previous.get(name, [])), by_key(latest.get(name, []))
        fields = list(table["columns"])
        updates = [ident(k) + "=excluded." + ident(k) for k in fields if k not in keys]
        stmt = (
            "INSERT INTO "
            + tab(name)
            + " ("
            + columns(fields)
            + ") VALUES ("
            + ",".join("?" for _ in fields)
            + ") ON CONFLICT("
            + columns(keys)
            + ") DO "
        )
        stmt += "UPDATE SET " + ",".join(updates) if updates else "NOTHING"
        for key, row in after.items():
            if before.get(key) != row:
                yield dict(
                    table=name,
                    key=compact(key),
                    sql=stmt,
                    values=[row[k] for k in fields],
                )
        for key in before.keys() - after.keys():
            yield dict(
                table=name,
                key=compact(key),
                sql="DELETE FROM "
                + tab(name)
                + " WHERE "
                + " AND ".join(ident(k) + "=?" for k in keys),
                values=key,
            )


def run(work, sock):
    sandbox = Sandbox(work, sock)
    schema = sandbox.schema()
    target = HERE / ".generated/schema.json"
    target.parent.mkdir(exist_ok=True)
    target.write_text(json.dumps(schema, indent=2, ensure_ascii=False) + "\n")
    definition = list(ddl(schema))
    (target.parent / "import.sql").write_text(";\n".join(definition) + ";\n")
    print(
        len(schema),
        "tables",
        sum(len(t["columns"]) for t in schema.values()),
        "columns",
        len(definition),
        "DDL statements",
    )
    if args.check:
        baseline = json.loads(
            (ROOT / "docs/delivery/cloudflare/schema.json").read_text()
        )
        if sorted(ddl(baseline)) != sorted(definition):
            raise RuntimeError("Generated mapping drift")
        if (HERE / "import/schema.sql").read_text() != ";\n".join(
            ddl(baseline)
        ) + ";\n":
            raise RuntimeError("Stored DDL drift")
    if not args.exercise:
        print("Dry run. No rows exported.")
        return
    proof = sandbox.seed().strip()
    if len(proof) != 64:
        raise RuntimeError("Unexpected synthetic seed result")
    initial = {n: sandbox.fetch(n, t) for n, t in schema.items()}
    sandbox.sql(
        "UPDATE confessions SET status='hidden',visibility_version=visibility_version+1 WHERE id=9007199254740993"
    )
    current = dict(
        initial, confessions=sandbox.fetch("confessions", schema["confessions"])
    )
    payload = dict(
        ddl=definition,
        tables=list(schema),
        first=list(actions(schema, {}, initial)),
        delta=list(actions(schema, initial, current)),
        reverse=list(actions(schema, current, initial)),
        counts={n: len(r) for n, r in initial.items()},
        expected={n: checksum(r) for n, r in initial.items() if r},
    )
    proc = subprocess.run(
        ["node_modules/.bin/tsx", "scripts/transfer.ts"],
        cwd=HERE,
        env={"PATH": ENV["PATH"], "HOME": ENV["HOME"]},
        input=json.dumps(payload),
        stdout=subprocess.PIPE,
        text=True,
        timeout=100,
        check=True,
    )
    result = json.loads(proc.stdout)
    sandbox.seed(dict(sealed=result["sealed"], digest=proof))
    start = time.monotonic()
    sandbox.reverse(result["back"], schema)
    elapsed = round((time.monotonic() - start) * 1000, 1)
    sandbox.reverse(result["back"], schema)
    print(
        "PASS",
        len(payload["first"]),
        "synthetic records, interrupted import, resume, replay, foreign keys, MFA, delta, rollback",
        round(result["rollbackMs"], 1),
        "ms, reverse sync and verification",
        elapsed,
        "ms",
    )


if __name__ == "__main__":
    cli = argparse.ArgumentParser()
    cli.add_argument(
        "--exercise", action="store_true", help="Use ephemeral synthetic databases only"
    )
    cli.add_argument(
        "--check", action="store_true", help="Verify the checked-in target schema"
    )
    args = cli.parse_args()
    if (ROOT / ".env").exists() or (ROOT / ".env.testing").exists():
        raise SystemExit("Clean checkout required")
    isolated_mariadb(run)
