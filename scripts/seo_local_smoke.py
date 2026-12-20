"""Run both release checks against one disposable synthetic, loopback-only Laravel instance."""
from pathlib import Path
import shutil
import socket
import subprocess
import sys
from tempfile import TemporaryDirectory
import time
import urllib.request

from seo_bench import ROOT, checkout, isolated


SEED = r"""
use App\Models\Confession;
use App\Support\Lavbe\LocaleRegistry;
use App\Support\Lavbe\SubtopicIndex;
use Illuminate\Contracts\Console\Kernel;
require 'vendor/autoload.php';
$app=require 'bootstrap/app.php';
$app->loadEnvironmentFrom('.env.synthetic-absent');
$kernel=$app->make(Kernel::class);
$kernel->bootstrap();
if (!$app->environment('testing') || config('database.default')!=='sqlite'
 || config('database.connections.sqlite.url')
 || config('database.connections.sqlite.database')!==getenv('DB_DATABASE')
 || config('app.url')!==getenv('APP_URL') || filesize(getenv('DB_DATABASE'))!==0) exit(2);
Illuminate\Support\Facades\Http::preventStrayRequests();
if ($kernel->call('migrate',['--force'=>true])!==0) exit(3);
foreach (app(LocaleRegistry::class)->all() as $locale) {
    for ($i=1; $i<=6; $i++) {
        $item=Confession::factory()->create([
            'locale'=>$locale['code'], 'category_key'=>'family',
            'title'=>'Synthetic check '.$i, 'body'=>str_repeat('Local check. ',15).$i,
            'published_at'=>now()->subMinutes($i),
        ]);
        app(SubtopicIndex::class)->override($item->id,$item->public_revision_id,'mother');
    }
}
"""
ROUTER = r"""<?php
if (PHP_SAPI!=='cli-server' || ($_SERVER['REMOTE_ADDR']??null)!=='127.0.0.1'
    || 'http://'.($_SERVER['HTTP_HOST']??'')!==getenv('APP_URL')
    || !in_array($_SERVER['REQUEST_METHOD'],['GET','HEAD'],true)
    || !preg_match('~^/(robots\.txt|sitemap[-a-z0-9]*\.xml|[a-z-]{2,5}(?:/topics/family(?:/mother)?|/confession/[a-f0-9-]{36})?)$~D', $_SERVER['REQUEST_URI'])) {
    http_response_code(403);exit;
}
require getcwd().'/public/index.php';
"""


def main():
    checkout(ROOT)
    php = shutil.which("php")
    if not php:
        raise SystemExit("PHP CLI required.")
    if any(f.exists() for f in (ROOT / ".env", ROOT / ".env.testing")):
        raise SystemExit("Use a clean, isolated checkout without dotenv files.")
    with TemporaryDirectory(prefix="lavbe-local-seo-") as folder:
        work = Path(folder).resolve()
        env = isolated(work)
        with socket.socket() as sock:
            sock.bind(("127.0.0.1", 0))
            address = "127.0.0.1:" + str(sock.getsockname()[1])
        origin = env["APP_URL"] = "http://" + address
        env.update(NO_PROXY="*", no_proxy="*", SEARCH_CONSOLE_AUTOMATION="false",
                   LAVBE_AI_ENABLED="false", LAVBE_EXTERNAL_TAGS_READY="false")
        router = work / "router.php"
        router.write_text(ROUTER)

        def run(label, *argv):
            result = subprocess.run(argv, cwd=ROOT, env=env, capture_output=True, timeout=300)
            if result.returncode:
                raise SystemExit(f"FAIL {label} ({result.returncode})")
            print("PASS", label, flush=True)

        run("17 synthetic locales", php, "-r", SEED)
        server = subprocess.Popen([php, "-S", address, str(router)], cwd=ROOT, env=env,
                                  stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        try:
            for _ in range(100):
                if server.poll() is not None:
                    raise SystemExit("Loopback server stopped.")
                try:
                    with urllib.request.urlopen(origin + "/robots.txt", timeout=5) as response:
                        if response.status == 200:
                            break
                except OSError:
                    time.sleep(.1)
            else:
                raise SystemExit("No loopback response.")
            run("check_seo_release.py", sys.executable, "-B", "scripts/check_seo_release.py", origin)
            run("lavbe:seo-audit", php, "artisan", "lavbe:seo-audit")
        finally:
            if server.poll() is None:
                server.terminate()
            server.wait(timeout=10)


if __name__ == "__main__":
    main()
