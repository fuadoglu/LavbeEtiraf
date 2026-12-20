"""Exercise a frozen Worker delta in two fresh local database runtimes.

No external bindings, import paths, database URLs or persistent state.
Use from cloudflare/ after a local build and PHP dependency installation.
"""
import json
import os
from pathlib import Path
import re
import stat
import subprocess
import sys
import uuid

HERE = Path(__file__).resolve().parent
BASE = Path.cwd()
if (
    BASE.name != "cloudflare"
    or BASE not in HERE.parents
    or len(sys.argv) != 1
    or not (BASE / ".generated/dist/index.js").is_file()
):
    raise SystemExit("Run the offline drill from cloudflare/ after a local build")
sys.path.insert(0, str(BASE / "scripts"))

from isolated import ENV, ROOT
from migrate import Sandbox, isolated_mariadb


def isolated(cmd, env, payload):
    proc = subprocess.run(
        cmd,
        cwd=BASE,
        env=dict(env, LAVBE_BRIDGE="offline"),
        input=json.dumps(payload, ensure_ascii=False),
        encoding="utf-8",
        capture_output=True,
        timeout=120,
    )
    if proc.returncode:
        stage = re.search(r"^Bridge refused at ([a-zA-Z_0-9 -]{1,64})$", proc.stderr, re.M)
        raise RuntimeError(stage[1] if stage else "subprocess")
    if len(proc.stdout) > 100000:
        raise RuntimeError("projection size")
    return json.loads(proc.stdout)


def rehearse(work, socket):
    if not stat.S_ISSOCK(socket.stat().st_mode) or socket.parent != work:
        raise RuntimeError("isolated socket")
    # Quoted env strings are necessary because Laravel parses bare null.
    ENV["LOG_CHANNEL"] = '"null"'
    source = Sandbox(work, socket)
    source.seed()
    # One trusted binding exists in both fixtures. No staff identity lookup by
    # mail address, public name or session secret.
    actor = str(uuid.uuid4())
    source.sql(
        "INSERT INTO moderator_grants(user_id,role,locale,reason,is_active) "
        "VALUES(1,'moderator','en','Synthetic rehearsal',1)"
    )
    packet = isolated(
        ["node", "--import", "tsx", str(HERE / "worker.ts")],
        {"PATH": ENV["PATH"], "HOME": str(work), "WRANGLER_SEND_METRICS": "false"},
        {"actor": actor, "key": source.env["APP_KEY"]},
    )
    if set(packet) != {"delta", "proofs", "now", "freezeMs"}:
        raise RuntimeError("packet shape")
    freeze_ms = packet.pop("freezeMs")
    report = isolated(
        ["php", str(HERE / "restore.php")],
        dict(source.env, LAVBE_BRIDGE_REVIEWER=actor),
        packet,
    )
    expected = {
        "stories": 2,
        "public": 1,
        "revisions": 3,
        "comments": 1,
        "owners": 3,
        "audits": 2,
        "outbox": 1,
        "replay": 0,
    }
    if (
        report.get("counts") != expected
        or not isinstance(report.get("restore_ms"), int)
        or not isinstance(report.get("device_ms"), int)
        or not isinstance(freeze_ms, int)
    ):
        raise RuntimeError("report shape")
    print(
        "PASS synthetic Worker -> MariaDB: 2 stories (1 published), 3 revisions, "
        "1 pending comment, 3 recovery proofs, 2 audits, 1 publication outbox. "
        "Unsupported deltas, stale credentials and collisions rejected. Replay 0. "
        f"Frozen export {freeze_ms} ms. Import + application checks {report['restore_ms']} ms. "
        "Existing encrypted Laravel device binding verified across both runtimes, "
        f"native device import blocked, two explicit receipt claims with CSRF verified. Device drill {report['device_ms']} ms."
    )


if __name__ == "__main__":
    if ROOT != BASE.parent or any((ROOT / n).exists() for n in (".env", ".env.testing")):
        raise SystemExit("Requires isolated checkout without dotenv")
    os.umask(0o077)
    try:
        isolated_mariadb(rehearse)
    except Exception as exc:
        # No SQL, values, traceback or child process output on an error path.
        reason = "isolated process"
        if type(exc) is RuntimeError and re.fullmatch(r"[a-zA-Z_0-9 -]{1,64}", str(exc)):
            reason = str(exc)
        raise SystemExit("Synthetic bridge refused at " + reason) from None
