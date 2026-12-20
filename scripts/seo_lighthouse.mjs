// A8 lab measurement. Install the pinned tools in a temporary directory beside this file.
// Usage: node seo_lighthouse.mjs /absolute/path/to/trusted-built-laravel-checkout
import { spawn, spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { once } from "node:events";
import { cpSync, existsSync, lstatSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import lighthouse from "lighthouse";
import puppeteer from "puppeteer-core";

const chrome = process.env.CHROME_PATH || "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const host = "127.0.0.1";
const paths = {
    feed: "/az",
    category: "/az/topics/family",
    story: "/az/confession/00000000-0000-4000-8000-000000000001",
};
const targets = {performance:90,accessibility:95,seo:100};
const metrics = {
    fcp_ms:"first-contentful-paint", lcp_ms:"largest-contentful-paint",
    tbt_ms:"total-blocking-time", cls:"cumulative-layout-shift", speed_index_ms:"speed-index",
};
const phpFlags=["-d","allow_url_fopen=0","-d","display_errors=0","-d","disable_functions=curl_exec,curl_multi_exec,fsockopen,pfsockopen,stream_socket_client,socket_connect"];
const seed=String.raw`
use App\Models\Confession;
use App\Support\Lavbe\LocaleRegistry;
use Illuminate\Contracts\Console\Kernel;
use Illuminate\Support\Facades\Http;
if (PHP_SAPI !== 'cli' || getenv('APP_ENV') !== 'testing' || file_exists('.env')
    || getenv('DB_DATABASE') !== getcwd().'/database/fixture.sqlite' || filesize(getenv('DB_DATABASE')) !== 0
    || !preg_match('~^http://127\.0\.0\.1:\d+$~D',getenv('APP_URL'))) exit(2);
require 'vendor/autoload.php';
$app=require 'bootstrap/app.php';
$kernel=$app->make(Kernel::class);
$kernel->bootstrap();
Http::preventStrayRequests();
if (!$app->environment('testing') || config('database.default') !== 'sqlite'
    || config('database.connections.sqlite.url') || config('database.connections.sqlite.database') !== getenv('DB_DATABASE')
    || $kernel->call('migrate',['--force'=>true]) !== 0) exit(3);
$keys=array_column(app(LocaleRegistry::class)->catalog()['categories'],'key');
for($i=1;$i<=36;$i++){
    $item = Confession::factory()->create([
        'locale'=>'az', 'category_key'=>$i%2 ? 'family' : $keys[intdiv($i,2)%12],
        'public_id'=>sprintf('00000000-0000-4000-8000-%012x',$i),
        'author_alias'=>sprintf('Lavbe #%08X',$i),
        'title'=>'Sınaq gündəliyindən bir səhifə '.$i,
        'body'=>str_repeat('Bu mətn yalnız yerli sınaq üçündür. ', 2+$i%5).$i,
        'published_at'=>now()->subMinutes($i),
    ]);
    app(App\Support\Lavbe\SubtopicIndex::class)->override($item->id,$item->public_revision_id,$item->category_key==='family'?'mother':null);
}
if(Confession::query()->public()->count()!==36) exit(4);
`;
const router=String.raw`<?php
if (PHP_SAPI!=='cli-server' || ($_SERVER['REMOTE_ADDR']??'')!=='127.0.0.1'
    || 'http://'.($_SERVER['HTTP_HOST']??'')!==getenv('APP_URL')
    || !in_array($_SERVER['REQUEST_METHOD'],['GET','HEAD'],true)) {
    http_response_code(403); exit;
}
$path=parse_url($_SERVER['REQUEST_URI'], PHP_URL_PATH);
if(preg_match('~^/(?:build/assets|icons)/[a-zA-Z0-9_./-]+$~D',$path) && !str_contains($path,'..')
    || in_array($path,['/favicon.ico','/offline.html','/offline-copy.json','/sw.js'],true)) return false;
if(!in_array($path,['/az','/az/topics/family','/az/confession/00000000-0000-4000-8000-000000000001','/az/manifest.webmanifest','/robots.txt'],true)){
    http_response_code(404);exit;
}
require __DIR__.'/public/index.php';
`;

function copyApp(root, work) {
    for (const entry of ["app","bootstrap/app.php","bootstrap/providers.php","composer.json","config",
        "database/factories","database/migrations","public/build","public/icons","public/favicon.ico",
        "public/index.php","public/offline.html","public/offline-copy.json","public/sw.js",
        "resources","routes","spec","vendor"]) {
        cpSync(join(root, entry), join(work, entry), {
            recursive:true, filter: file => !lstatSync(file).isSymbolicLink() && !basename(file).startsWith(".env"),
        });
    }
    for (const dir of ["bootstrap/cache","storage/logs","storage/framework/cache","storage/framework/sessions","storage/framework/views"]) {
        mkdirSync(join(work,dir),{recursive:true});
    }
    writeFileSync(join(work,"database/fixture.sqlite"),"",{flag:"wx",mode:0o600});
    writeFileSync(join(work,"router.php"),router,{flag:"wx"});
}

async function unusedPort(){
    const s=createServer();
    s.listen(0,host);
    await once(s,"listening");
    const {port}=s.address();
    await new Promise(resolve=>s.close(resolve));
    return port;
}

async function preflight(origin,server){
    for(const path of Object.values(paths)){
        let ok=false;
        for(let i=0;i<30&&server.exitCode===null;i++){
            try {
                const response=await fetch(origin+path,{redirect:"error",signal:AbortSignal.timeout(5000)});
                if(!response.ok) throw new Error("Unexpected local status");
                const html=await response.text();
                ok=html.includes("<main") && !/<meta\b[^>]*name=["']robots["'][^>]*\bnoindex\b/i.test(html)
                    && !/\bnoindex\b/i.test(response.headers.get("X-Robots-Tag") || "")
                    && html.includes('rel="canonical" href="'+origin+path+'"');
                break;
            } catch {
                await delay(100);
            }
        }
        if(!ok)throw new Error("Preflight failed");
    }
}

async function audit(browser,url,origin) {
    const context=await browser.createBrowserContext();
    try {
        const page=await context.newPage();
        let blocked=0;
        await page.setRequestInterception(true);
        page.on("request", request=>{
            const target=new URL(request.url());
            const local=target.origin===origin || ["data:","about:"].includes(target.protocol);
            if(!local)blocked++;
            if(!request.isInterceptResolutionHandled()){
                void (local ? request.continue() : request.abort()).catch(()=>{});
            }
        });
        const {lhr}=await lighthouse(url,{
            logLevel:"silent",formFactor:"mobile",throttlingMethod:"simulate",
            disableFullPageScreenshot:true,
            skipAudits:["screenshot-thumbnails","final-screenshot"],
            onlyCategories:Object.keys(targets), output:"json",
        },undefined,page);
        if(blocked || lhr.runtimeError || lhr.finalDisplayedUrl!==url || lhr.configSettings.formFactor!=="mobile") throw new Error("Invalid audit");
        const result={scores:{},timings:{},failed:[],version:lhr.lighthouseVersion};
        for(const key of Object.keys(targets)){
            const category=lhr.categories[key];
            if(typeof category.score!=="number") throw new Error("Missing category");
            result.scores[key]=Math.round(100*category.score);
            for(const ref of category.auditRefs){
                const audit=lhr.audits[ref.id];
                if(ref.weight>0 && audit && (audit.scoreDisplayMode==="error" || (audit.score!==null&&audit.score<1)))
                    result.failed.push(ref.id);
            }
        }
        for(const [name,key] of Object.entries(metrics)){
            const value=lhr.audits[key]?.numericValue;
            if(!Number.isFinite(value))throw new Error("Missing metric");
            result.timings[name]=Math.round(value*1000)/1000;
        }
        return result;
    } finally {
        await context.close();
    }
}

function summarize(runs){
    const median=key=>Object.fromEntries(Object.keys(runs[0][key]).map(k=>[k,runs.map(item=>item[key][k]).sort((a,b)=>a-b)[1]]));
    const scores=median("scores");
    const missed=Object.keys(targets).filter(k=>scores[k]<targets[k]);
    const failed={};
    for (const run of runs)
        for(const key of new Set(run.failed)) failed[key]=(failed[key]??0)+1;
    return {median_scores:scores,median_metrics:median("timings"),below_target:missed,failed_scored_audits:failed};
}

async function main(){
    let stage="prepare",browser,server,work;
    try {
        if(!process.argv[2] || !existsSync(chrome))throw new Error("Missing checkout or Chrome");
        const root=realpathSync(process.argv[2]);
        if(!existsSync(join(root,"public/build/manifest.json"))) throw new Error("Missing assets");
        work=realpathSync(mkdtempSync(join(tmpdir(),"lavbe-lighthouse-")));
        copyApp(root,work);
        stage="loopback";
        const port=await unusedPort(), origin="http://"+host+":"+port;
        const env={
            HOME:work,TMPDIR:work,APP_ENV:"testing",APP_DEBUG:"false",APP_URL:origin,
            APP_KEY:"base64:"+randomBytes(32).toString("base64"),
            DB_CONNECTION:"sqlite",DB_DATABASE:join(work,"database/fixture.sqlite"),
            LOG_CHANNEL:"null",SESSION_DRIVER:"array",CACHE_STORE:"array",MAIL_MAILER:"array",QUEUE_CONNECTION:"sync",
        };
        stage="seed";
        const php=spawnSync("php",[...phpFlags,"-r",seed],{cwd:work,env:{...env,PATH:process.env.PATH},stdio:"ignore",timeout:90000});
        if(php.status!==0)throw new Error("Seeding failed");
        stage="serve";
        server=spawn("php",[...phpFlags,"-S",host+":"+port,"-t","public","router.php"],{cwd:work,env:{...env,PATH:process.env.PATH},stdio:"ignore"});
        await preflight(origin,server);
        stage="browser";
        browser=await puppeteer.launch({
            executablePath:chrome,headless:true,env:{HOME:work,TMPDIR:work,PATH:process.env.PATH},userDataDir:join(work,"chrome"),pipe:true,dumpio:false,
            args:["--disable-background-networking","--disable-component-update","--disable-sync","--disable-breakpad",
                "--disable-crash-reporter","--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1",
                "--proxy-server=http://127.0.0.1:1","--proxy-bypass-list=127.0.0.1"],
        });
        const results=Object.fromEntries(Object.keys(paths).map(key=>[key,[]]));
        for(let n=0;n<3;n++){
            for(const [name,path] of Object.entries(paths)){
                stage="audit "+name+" "+(n+1);
                results[name].push(await audit(browser,origin+path,origin));
            }
        }
        const output={
            chrome:await browser.version(), lighthouse:results.feed[0].version,
            form_factor:"mobile", throttling:"simulate",runs:3,targets,
            pages:Object.fromEntries(Object.entries(results).map(([key,samples])=>[key,summarize(samples)])),
        };
        console.log(JSON.stringify(output,null,2));
        if(Object.values(output.pages).some(page=>page.below_target.length))process.exitCode=1;
    } catch (error) {
        const code=/^[A-Z0-9_]+$/.test(error.code)? " ("+error.code+")":"";
        console.error("Local Lighthouse measurement unavailable during "+stage+code+".");
        process.exitCode=2;
    } finally {
        if(browser)await browser.close().catch(()=>{});
        if(server&&server.exitCode===null){
            server.kill("SIGTERM");
            await once(server,"exit").catch(()=>{});
        }
        if(work)rmSync(work,{recursive:true,force:true,maxRetries:5,retryDelay:150});
    }
}
await main();
