"""Build and verify an unconfigured Laravel release from the current Git commit."""

import argparse
import gzip
import hashlib
import io
import json
import os
from pathlib import Path, PurePosixPath
import shutil
import subprocess
import tarfile
from tempfile import TemporaryDirectory


ROOT = Path(__file__).resolve().parents[1]
REQUIRED = {
    "artisan", "composer.json", "composer.lock", "bootstrap/app.php", "bootstrap/providers.php",
    "routes/web.php", "routes/console.php", "scripts/build_offline_copy.php",
    "spec/catalog.json", "spec/locale-contract.json", "spec/subtopics.json",
    "resources/fonts/Caveat-OFL.txt", "resources/fonts/Onest-OFL.txt", "resources/fonts/SourceSerif4-OFL.txt",
    "public/index.php", "public/.htaccess", "public/favicon.ico", "public/offline.html",
    "public/offline-copy.json", "public/sw.js", "public/icons/flags/LICENSE", "public/icons/lucide/LICENSE",
}
BUILD_ONLY = {"package-lock.json", "package.json", "scripts/sync_lucide.py", "vite.config.js"}
WRITABLE = {
    "bootstrap/cache", "storage/app/private", "storage/app/public", "storage/logs",
    "storage/framework/cache/data", "storage/framework/cache/locks",
    "storage/framework/sessions", "storage/framework/views",
}
ENTRIES = {"resources/css/app.css", "resources/css/lavbe.css", "resources/css/staff.css",
           "resources/js/app.js", "resources/js/bulk-plan.js"}


def safe(name):
    path = PurePosixPath(name)
    if name == "public/.htaccess":
        return True
    return (bool(path.parts) and not path.is_absolute() and str(path) == name and "\\" not in name
            and not any(p.startswith(".") or p.lower() in {"node_modules", "tests", "auth.json"}
                        for p in path.parts)
            and not name.lower().endswith((".sqlite", ".sqlite3", ".key", ".pem", ".log", ".sql")))


def runtime(name):
    return safe(name) and (
        name in REQUIRED
        or name.startswith(("app/", "config/", "database/migrations/")) and name.endswith(".php")
        or name.startswith("resources/views/") and name.endswith(".blade.php")
        or name.startswith("resources/lang/") and name.endswith((".php", ".json"))
        or name.startswith("resources/fonts/") and name.endswith("-OFL.txt")
        or name.startswith("public/icons/") and name.endswith((".svg", ".png"))
    )


def run(args, cwd, env):
    result = subprocess.run(args, cwd=cwd, env=env, stdin=subprocess.DEVNULL,
                            stdout=subprocess.PIPE, stderr=subprocess.PIPE, timeout=600)
    if result.returncode:
        # Composer and npm diagnostics can contain private registry configuration.
        raise RuntimeError(f"{' '.join(args[:2])} failed (exit {result.returncode})")
    return result.stdout


def extract_file(archive, item, target):
    if not item.isfile() or not safe(item.name):
        raise RuntimeError("Unsafe archive entry")
    path = target / item.name
    path.parent.mkdir(parents=True, exist_ok=True)
    with archive.extractfile(item) as source, path.open("xb") as dest:
        shutil.copyfileobj(source, dest)


def snapshot(commit, source, env):
    files = set()
    data = run(["git", "archive", "--format=tar", commit], ROOT, env)
    with tarfile.open(fileobj=io.BytesIO(data)) as archive:
        for item in archive:
            name = item.name
            if item.isdir():
                continue
            if runtime(name):
                files.add(name)
            elif name not in BUILD_ONLY and not name.startswith(
                    ("resources/js/", "resources/css/", "resources/fonts/", "resources/images/")):
                continue
            extract_file(archive, item, source)
    if not REQUIRED <= files or not any(f.startswith("database/migrations/") for f in files):
        raise RuntimeError("Missing required application files or migrations")
    for folder in WRITABLE | {"database/seeders", "database/factories"}:
        (source / folder).mkdir(parents=True, exist_ok=True)
    return files


def read_json(root, path):
    return json.loads((root / path).read_bytes())


def check_runtime(root):
    def revisions(rows):
        return {p["name"]: (p["version"], p["dist"]["reference"]) for p in rows}

    packages = read_json(root, "vendor/composer/installed.json")
    locked = read_json(root, "composer.lock")["packages"]
    if packages["dev"] or revisions(packages["packages"]) != revisions(locked):
        raise RuntimeError("Vendor packages differ from the production lock")
    catalog = read_json(root, "spec/catalog.json")
    art = {f"resources/images/category-art/{category['key']}-{side}.webp"
           for category in catalog["categories"] for side in ("left", "right")}
    manifest = read_json(root, "public/build/manifest.json")
    if not (ENTRIES | art) <= manifest.keys():
        raise RuntimeError("Incomplete Vite entry points or illustrations")
    if any(not manifest[key]["file"].endswith(".webp") for key in art):
        raise RuntimeError("Expected WebP category illustrations")
    for entry in manifest.values():
        for asset in [entry["file"], *entry.get("assets", []), *entry.get("css", [])]:
            if not safe(asset) or not asset.startswith("assets/") or not (root / "public/build" / asset).is_file():
                raise RuntimeError("Invalid Vite asset reference")


def package(source, files, output, timestamp):
    for folder in ("vendor", "public/build"):
        for path in (source / folder).rglob("*"):
            name = path.relative_to(source).as_posix()
            if path.is_symlink():
                raise RuntimeError("Unexpected dependency symlink")
            if path.is_file() and folder == "public/build" and name != "public/build/manifest.json":
                if not name.startswith("public/build/assets/") or path.suffix not in {
                        ".css", ".js", ".svg", ".webp", ".woff2"}:
                    raise RuntimeError("Unexpected public asset")
            if path.is_file() and safe(name):
                files.add(name)
    directories = set(WRITABLE)
    for name in files | WRITABLE:
        directories.update(str(p) for p in PurePosixPath(name).parents if str(p) != ".")
    with output.open("xb") as raw, gzip.GzipFile(filename="", mode="wb", fileobj=raw, mtime=timestamp) as gz:
        with tarfile.open(fileobj=gz, mode="w|") as archive:
            for name in sorted(files | directories):
                info = tarfile.TarInfo(name)
                info.mtime = timestamp
                if name in directories:
                    info.type, info.mode = tarfile.DIRTYPE, 0o755
                    archive.addfile(info)
                    continue
                path = source / name
                if not path.is_file() or path.is_symlink():
                    raise RuntimeError("Expected a regular release file")
                info.size = path.stat().st_size
                info.mode = 0o755 if name == "artisan" or name.startswith("vendor/bin/") else 0o644
                with path.open("rb") as content:
                    archive.addfile(info, content)
    return files | directories


def verify(output, expected, target, env):
    with tarfile.open(output, "r:gz") as archive:
        for item in archive:
            if not safe(item.name) or item.name not in expected:
                raise RuntimeError("Unexpected archive member")
            expected.remove(item.name)
            if item.isdir():
                (target / item.name).mkdir()
            else:
                extract_file(archive, item, target)
    if expected or any(any((target / path).iterdir()) for path in WRITABLE):
        raise RuntimeError("Missing archive files or nonempty runtime directories")
    check_runtime(target)
    routes = json.loads(run(["php", "artisan", "route:list", "--json"], target, dict(env, APP_ENV="production")))
    if not {"home", "subtopic.show", "confessions.public"} <= {route["name"] for route in routes}:
        raise RuntimeError("Missing application routes")


def build(folder, offline):
    folder = folder.resolve()
    if ROOT == folder or ROOT in folder.parents:
        raise RuntimeError("Choose an output directory outside the repository")
    folder.mkdir(parents=True, exist_ok=True)
    with TemporaryDirectory(prefix=".lavbe-build-", dir=folder) as scratch:
        work = Path(scratch)
        source, target, home = work / "source", work / "verify", work / "home"
        for path in (source, target, home):
            path.mkdir()
        env = dict(PATH=os.environ["PATH"], HOME=str(home), TMPDIR=str(work), LANG="C",
                   APP_ENV="testing", APP_DEBUG="false", APP_URL="http://localhost",
                   DB_CONNECTION="sqlite", DB_DATABASE=":memory:", SESSION_DRIVER="array",
                   CACHE_STORE="array", LOG_CHANNEL="null", MAIL_MAILER="array", QUEUE_CONNECTION="sync")
        meta = run(["git", "show", "-s", "--format=%H %ct", "HEAD"], ROOT, env)
        commit, timestamp = meta.decode().split()
        files = snapshot(commit, source, env)
        npm = ["npm", "ci", "--ignore-scripts", "--no-audit", "--no-fund"]
        if offline:
            npm.append("--offline")
            cache = Path.home() / ("Library/Caches/composer" if os.uname().sysname == "Darwin" else ".cache/composer")
            env.update(COMPOSER_DISABLE_NETWORK="1", COMPOSER_CACHE_DIR=str(cache),
                       npm_config_cache=str(Path.home() / ".npm"), npm_config_logs_max="0")
        run(["composer", "validate", "--no-check-publish", "--no-plugins"], source, env)
        run(["composer", "install", "--no-dev", "--prefer-dist", "--optimize-autoloader",
             "--no-interaction", "--no-progress", "--no-plugins", "--no-scripts"], source, env)
        run(["php", "scripts/build_offline_copy.php"], source, env)
        run(npm, source, env)
        run(["npm", "run", "build"], source, env)
        output = work / f"lavbe-{commit[:12]}.tar.gz"
        members = package(source, files, output, int(timestamp))
        verify(output, members, target, env)
        digest = hashlib.sha256(output.read_bytes()).hexdigest()
        final = folder / output.name
        output.chmod(0o600)
        output.replace(final)
        print(f"Commit {commit}\nSHA256 {digest}\nArchive {final}")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output-dir", required=True, type=Path)
    parser.add_argument("--offline", action="store_true", help="Use existing public dependency caches only")
    args = parser.parse_args()
    try:
        build(args.output_dir, args.offline)
    except (OSError, RuntimeError, subprocess.TimeoutExpired, tarfile.TarError, ValueError, KeyError) as exc:
        parser.exit(1, f"Release build failed: {exc}\n")
