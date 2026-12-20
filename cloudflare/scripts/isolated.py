"""Run Laravel as a disposable reference. Do not inherit a developer's DB or cloud bindings."""
import os
import base64
from pathlib import Path
import subprocess
import json

ROOT = Path(__file__).resolve().parents[2]
ENV = {
    'PATH': os.environ['PATH'], 'HOME': os.environ['HOME'], 'APP_ENV': 'testing',
    'APP_KEY': 'base64:'+base64.b64encode(os.urandom(32)).decode(),
    'APP_DEBUG': 'false', 'APP_URL': 'http://localhost', 'APP_LOCALE': 'en',
    'MAIL_MAILER': 'array', 'LOG_CHANNEL': 'null', 'DB_CONNECTION': 'sqlite',
    'DB_DATABASE': ':memory:', 'DB_URL': '', 'SESSION_DRIVER': 'array',
    'CACHE_STORE': 'array', 'QUEUE_CONNECTION': 'sync', 'FILESYSTEM_DISK': 'local',
    'LAVBE_AI_ENABLED': 'false', 'LAVBE_EXTERNAL_TAGS_READY': 'false',
    'SEARCH_CONSOLE_AUTOMATION': 'false', 'INDEXNOW_KEY': '',
    'APP_CONFIG_CACHE': str(ROOT / 'cloudflare/.generated/absent-config.php'),
    'APP_ROUTES_CACHE': str(ROOT / 'cloudflare/.generated/absent-routes.php'),
}


def laravel(*args):
    # Use the in-process bootstrap instead of artisan if the checkout has a live dotenv.
    if (ROOT / '.env').is_file() or (ROOT / '.env.testing').is_file():
        raise RuntimeError('Use a clean worktree without dotenv for the reference suite.')
    # The 100k reference fixture writes over 200 MB of SQLite pages on shared CI hosts.
    timeout = 420 if args == ("cloudflare/scripts/reference.php", "bench") else 180
    return subprocess.check_output(['php', *args], env=ENV, cwd=ROOT, text=True, timeout=timeout)


def route_list():
    return json.loads(laravel('artisan', 'route:list', '--json'))
