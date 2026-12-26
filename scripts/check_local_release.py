"""Run a synthetic backup/replay and parallel HTTP drill. Never targets a configured DB or domain."""
from concurrent.futures import ThreadPoolExecutor
import base64
import json
from http.cookiejar import CookieJar
import os
from pathlib import Path
import re
import secrets
import socket
import subprocess as sp
from tempfile import TemporaryDirectory
import time
import urllib.parse
import urllib.request
from uuid import uuid4

ROOT = Path(__file__).resolve().parents[1]


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args):
        raise RuntimeError("Unexpected local redirect")


def drill(work, sock):
    with socket.socket() as server:
        server.bind(("127.0.0.1", 0))
        base = "127.0.0.1:" + str(server.getsockname()[1])
    env = dict(os.environ, APP_ENV="local", APP_DEBUG="false", APP_URL="http://" + base,
               APP_KEY="base64:" + base64.b64encode(os.urandom(32)).decode(),
               DB_URL="", DB_SOCKET=str(sock), DB_USERNAME="root", DB_PASSWORD="",
               DB_DATABASE="drill", DB_CONNECTION="mysql", APP_CONFIG_CACHE=str(work / "config.php"),
               SESSION_DRIVER="database", SESSION_SECURE_COOKIE="false", CACHE_STORE="database",
               MAIL_MAILER="array", LOG_CHANNEL="null", QUEUE_CONNECTION="sync",
               LAVBE_RETENTION_SCHEDULED="false", LAVBE_EXTERNAL_TAGS_READY="false",
               LAVBE_AI_ENABLED="false", SEARCH_CONSOLE_AUTOMATION="false", INDEXNOW_KEY="")
    mysql = ["mariadb", "--no-defaults", "--socket=" + str(sock), "-uroot", "-BN"]

    def run(*args, **kw):
        return sp.run(args, cwd=ROOT, env=env, check=True, timeout=90, stdout=kw.pop("stdout", sp.PIPE), **kw).stdout

    def sql(query, db="drill"):
        return run(*mysql, db, "-e", query).decode().strip()

    run(*mysql, "-e", "CREATE DATABASE drill; CREATE DATABASE recovered;")
    run("php", "artisan", "migrate", "--force")
    run("php", "artisan", "db:seed", "--class=AzerbaijaniDemoConfessionSeeder", "--force")
    story = sql("SELECT public_id FROM confessions WHERE status='public' LIMIT 1")
    if not re.fullmatch("[0-9a-f-]{36}", story):
        raise RuntimeError("Missing synthetic story")
    detail = "/az/confession/" + story

    def request(path, post=None):
        client = urllib.request.build_opener(urllib.request.ProxyHandler({}), NoRedirect(),
                                             urllib.request.HTTPCookieProcessor(CookieJar()))
        def fetch(uri, data=None):
            with client.open("http://" + base + uri, data, timeout=20) as response:
                if response.status != (201 if data else 200):
                    raise RuntimeError("HTTP status failed")
                return response.read().decode()
        if post:
            token = re.search(r'name="_token" value="([^"]+)"', fetch(path))
            post.update(_token=token[1], idempotency_key=secrets.token_urlsafe(32) if path.endswith("write") else secrets.token_hex(16))
            fetch(path if path.endswith("write") else path + "/comments", urllib.parse.urlencode(post).encode())
        else:
            fetch(path)

    servers = []
    try:
        # Independent CLI servers share the isolated socket and contend on real tables.
        targets = [base]
        for _ in range(3):
            with socket.socket() as s:
                s.bind(("127.0.0.1", 0))
                targets.append("127.0.0.1:" + str(s.getsockname()[1]))
        for target in targets:
            servers.append(sp.Popen(["php", "-S", target, str(ROOT / "vendor/laravel/framework/src/Illuminate/Foundation/resources/server.php")],
                                    env=env, cwd=ROOT / "public", stdout=sp.DEVNULL, stderr=sp.DEVNULL))
        time.sleep(1)
        if any(proc.poll() is not None for proc in servers):
            raise RuntimeError("Synthetic server failed to start")
        request("/ready")
        paths = ["/az", detail, "/sitemap.xml", "/az/write", "/az/my", "/az/search"] * 6
        def parallel(item):
            i, path = item
            with urllib.request.build_opener(urllib.request.ProxyHandler({}), NoRedirect()).open(
                    "http://" + targets[1 + i % 3] + path, timeout=20) as result:
                if result.status != 200 or not result.read():
                    raise RuntimeError("Parallel HTTP check failed")
        start = time.monotonic()
        with ThreadPoolExecutor(8) as pool:
            tasks = [pool.submit(run, "php", "artisan", "schedule:run"),
                     pool.submit(request, "/az/write", dict(title="Synthetic drill", body="Synthetic pending story",
                                                            content_locale="az", age_confirmed=1, category_key="family")),
                     pool.submit(request, detail, dict(body="Synthetic pending comment"))]
            list(pool.map(parallel, enumerate(paths)))
            for task in tasks:
                task.result()
        if sql("SELECT COUNT(*) FROM confessions WHERE status='unpublished'") != "1" or sql(
                "SELECT COUNT(*) FROM confession_comments WHERE status='unpublished'") != "1" or sql(
                "SELECT COUNT(*) FROM scheduled_job_statuses WHERE job='heartbeat'") != "1":
            raise RuntimeError("Unexpected write or heartbeat state")
        print(f"Parallel drill: {len(paths)} GET, 2 submissions and cron passed in {time.monotonic()-start:.2f}s")
    finally:
        for proc in servers:
            proc.terminate()
            proc.wait(timeout=10)
    # Unlike the first story this one must stay public while its four targets are restricted.
    parent = int(sql(f"SELECT id FROM confessions WHERE status='public' AND public_id!='{story}' LIMIT 1"))

    def publish(model, foreign, fields):
        return int(sql(f"INSERT INTO {model}s SET {fields}, status='public', body='Synthetic {model}', published_at=NOW(); "
                       f"SET @target = LAST_INSERT_ID(); "
                       f"INSERT INTO {model}_revisions SET {foreign}_id=@target, revision=1, "
                       f"body='Synthetic {model}', status='approved'; "
                       f"UPDATE {model}s SET public_revision_id=LAST_INSERT_ID() WHERE id=@target; SELECT @target;"))

    def comment(thread="NULL"):
        return publish("confession_comment", "comment", f"confession_id={parent}, public_id='{uuid4()}', "
                       f"author_alias='Lavbe #ABCD1234', parent_comment_id={thread}")

    thread = comment()
    targets = [
        ("confession_comments", comment()),
        ("confession_comments", comment(thread)),
        ("comment_responses", publish("comment_response", "response", f"comment_id={thread}")),
        ("confession_continuations", publish("confession_continuation", "continuation",
                                            f"confession_id={parent}, public_id='{uuid4()}'")),
    ]
    backup = work / "snapshot.sql"
    with backup.open("wb") as target:
        run("mariadb-dump", "--no-defaults", "--socket=" + str(sock), "-uroot", "--single-transaction", "drill", stdout=target)
    sql(f"UPDATE confessions SET status='hidden', visibility_version=visibility_version+1 WHERE public_id='{story}'")
    for table, target in targets:
        sql(f"UPDATE {table} SET status='hidden', body='', visibility_version=visibility_version+1 WHERE id={target}")
    sql(f"UPDATE confessions SET visibility_version=visibility_version+{len(targets)} WHERE id={parent}")
    journal = work / "journal"
    with journal.open("wb") as target:
        run("php", "artisan", "lavbe:visibility-journal", stdout=target)
    start = time.monotonic()
    with backup.open("rb") as source:
        run(*mysql, "recovered", stdin=source)
    env.update(DB_DATABASE="recovered", APP_ENV="restore")
    if sql(f"SELECT status FROM confessions WHERE public_id='{story}'", "recovered") != "public":
        raise RuntimeError("Snapshot was not restored")
    for table, target in targets:
        if sql(f"SELECT status FROM {table} WHERE id={target}", "recovered") != "public":
            raise RuntimeError("Missing public participation in the restored snapshot")
    for expected in (1 + len(targets), 0):
        result = run("php", "artisan", "lavbe:visibility-journal", str(journal), "--apply")
        if result.decode().strip() != f"{expected} restrictions applied.":
            raise RuntimeError("Unexpected visibility replay count")
    for table, target in targets:
        if sql(f"SELECT COUNT(*) FROM {table} WHERE id={target} AND status='hidden' "
               "AND body='' AND visibility_version=2", "recovered") != "1":
            raise RuntimeError("Participation replay failed")
    if sql(f"SELECT COUNT(*) FROM confessions c JOIN confession_comments t ON t.confession_id=c.id "
           f"WHERE c.id={parent} AND c.status='public' AND t.id={thread} AND t.status='public'", "recovered") != "1":
        raise RuntimeError("Replay restricted unrelated public content")
    if sql(f"SELECT status FROM confessions WHERE public_id='{story}'", "recovered") != "hidden":
        raise RuntimeError("Visibility replay failed")
    print(f"Isolated MariaDB restore and visibility replay passed in {time.monotonic()-start:.2f}s")

    # Use another empty schema. Smoke tests and rollback must never see the developer's DB.
    run(*mysql, "-e", "CREATE DATABASE suite;")
    env.update(DB_DATABASE="suite", APP_ENV="testing", CACHE_STORE="array", SESSION_DRIVER="array",
               DB_HOST="127.0.0.1", DB_PORT="1", MODERATOR_LOCAL_SKIP_MFA="false")
    run("php", "artisan", "migrate", "--force")
    result = run("php", "vendor/bin/phpunit", "--do-not-cache-result", "--group=mysql")
    if result.startswith(b"{"):
        report = json.loads(result)
        if report["tests"] == 0 or report["result"] != "passed":
            raise RuntimeError("Database test group failed")
        print(f"MariaDB suite passed ({report['tests']} tests, {report['assertions']} assertions)")
    else:
        print("MariaDB suite passed")
    audit_steps = len(list((ROOT / "database/migrations").glob("2026_12_2[2345]_*.php")))
    if not audit_steps:
        raise RuntimeError("Missing release migrations")
    run("php", "artisan", "migrate:rollback", f"--step={audit_steps}", "--force")
    run("php", "artisan", "migrate", "--force")
    if any(sql(f"SELECT COUNT(*) FROM {table}", "suite") != "0" for table in ("editorial_calendar", "confession_subtopics")):
        raise RuntimeError("Unexpected state after migration replay")
    if sql("SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA='suite' "
           "AND TABLE_NAME='confession_revisions' AND COLUMN_NAME='subtopic_key'", "suite") != "1":
        raise RuntimeError("Missing author subtopic after migration replay")
    print("Rollback and reapplication passed")


def isolated_mariadb(callback):
    with TemporaryDirectory(prefix="lavbe-drill-", dir="/tmp") as directory:
        work = Path(directory)
        data = work / "data"
        sock = work / "db.sock"
        sp.run(["mariadb-install-db", "--no-defaults", "--datadir=" + str(data),
                "--auth-root-authentication-method=normal"], check=True, stdout=sp.DEVNULL)
        db = sp.Popen(["mariadbd", "--no-defaults", "--skip-networking", "--datadir=" + str(data),
                       "--socket=" + str(sock), "--pid-file=" + str(work / "db.pid"), "--log-error=" + str(work / "db.log")])
        try:
            for _ in range(100):
                if db.poll() is not None:
                    raise RuntimeError("MariaDB failed to start")
                if sock.is_socket():
                    break
                time.sleep(.1)
            else:
                raise RuntimeError("Local database socket unavailable")
            callback(work, sock)
        finally:
            db.terminate()
            db.wait(timeout=20)


if __name__ == "__main__":
    isolated_mariadb(drill)
