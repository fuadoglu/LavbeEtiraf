"""Offline scenario estimates using checked-in, aggregate D1 observations."""
from pathlib import Path
import csv
import json
import math

OUT = Path(__file__).resolve().parents[2] / 'docs/delivery/cloudflare'
scale = json.loads((OUT / 'scale.json').read_text())[-1]
load = json.loads((OUT / 'load.json').read_text())['output']
profile = {row['name']: row for row in load}
search = profile['search']
assert search['method'] == 'POST' and search['throttleWrites'] > 0
assert scale['n'] == sum(scale['calls']) and scale['rankedPageReads'] == sum(scale['rankedByBucket'])

# The scale exercise starts with flat public snapshots. Cost the linked-revision
# variant and keep the flat baseline separate so old measurements remain legible.
day_off, day_on = json.loads((OUT / 'queue-sample.json').read_text())
base, grams, linked, ranked, pages, *long_texts = json.loads((OUT / 'index-options.json').read_text())
assert base['size'] == scale['size'] == 100_000 and pages['rankedPages'] == 4
assert ranked['n'] == scale['n'] and base['baseWrites'] == scale['cumulativeWritten']
assert all(row['ticks'] == 1440 and 0 < row['calls']['max_per_tick'] <= 50 for row in (day_off, day_on))
assert not day_off['discovery'] and day_on['discovery']
assert base['baseBytes'] < linked['linkedBytes'] - grams['extraBytes']
means = {m['method']: m['reads'] / ranked['n'] for m in ranked['stats']}
assert set(means) == {'current', 'grams', 'gramsPacked', 'packed'}
search_reads = means['current'] + search['throttleReads'] + profile['searchForm']['reads']
index_writes = (base['baseWrites'] + linked['revisionWrites']) / base['size']
# Preserve the original ten operational writes per submission and 0.15
# engagement writes per dynamic view. Each POST also hits a fresh rate bucket.
post_writes = index_writes + 10 + search['throttleWrites'] + profile['writeForm']['writes']
view_writes = .15 + .02 * (search['writes'] + profile['searchForm']['writes'])


def view_reads(detail, ranking=search_reads):
    return (.22 * profile['feed']['reads'] + .11 * profile['category']['reads']
            + .65 * profile[detail]['reads'] + .02 * ranking)


def optional_price(requests, cpu, reads, writes, queue, storage):
    return (5 + max(0, requests - 10_000_000) * .30 / 1e6
            + max(0, cpu - 30_000_000) * .02 / 1e6
            + max(0, reads - 25e9) * .001 / 1e6 + max(0, writes - 50e6) / 1e6
            + max(0, queue * 30 - 1e6) * .4 / 1e6 + max(0, storage / 1e9 - 5) * .75)


rows = []
for posts in (75, 100):
    for views in (10_000, 100_000, 500_000, 1_000_000, 5_000_000, 10_000_000):
        dynamic = math.ceil(views * 1.25)
        admin, ticks = 200, 1440
        # 2% of dynamic views are search POST results, each preceded by GET.
        # One write GET and POST per new story are additional requests.
        form_gets = math.ceil(dynamic * .02)
        daily_fixed = admin + ticks + 2 * posts
        peak = math.ceil(dynamic / 30 * 2)
        per_day = math.ceil((dynamic + form_gets) / 30 * 2) + daily_fixed
        requests = dynamic + form_gets + 30 * daily_fixed
        cpu = requests * 5
        # Includes heartbeat, daily jobs and cleanup across a full synthetic day.
        cron_reads, cron_writes = (day_on[k]['per_day'] for k in ('reads', 'writes'))
        background = admin * 30 + cron_reads + posts * (
            20 + search['throttleReads'] + profile['writeForm']['reads'])
        reads = math.ceil(peak * view_reads('detail')) + background
        writes = math.ceil(peak * view_writes + posts * post_writes + admin + cron_writes)
        queue = 0  # durable D1 queue in this configuration
        growth = (scale['size'] + posts * 30) / scale['size']
        storage = math.ceil(growth * (linked['linkedBytes'] - grams['extraBytes']) * 4)
        ratios = {'requests': per_day / 100_000, 'reads': reads / 5_000_000,
                  'writes': writes / 100_000, 'queue': queue / 10_000,
                  'single_db': storage / 500_000_000, 'account_db': storage / 5_000_000_000}
        first = max(ratios, key=ratios.get)
        month_reads = math.ceil(dynamic * view_reads('detail')) + 30 * background
        month_writes = math.ceil(dynamic * view_writes + 30 * (posts * post_writes + admin + cron_writes))
        paid = optional_price(requests, cpu, month_reads, month_writes, queue, storage)

        # Independent sensitivity: all detail pages have full recommendation
        # pools, top-level discussions, reply previews and continuations.
        populated_peak_reads = math.ceil(peak * view_reads('detailPopulated')) + background
        populated_month_reads = math.ceil(dynamic * view_reads('detailPopulated')) + 30 * background
        populated_paid = optional_price(requests, cpu, populated_month_reads, month_writes, queue, storage)

        # Worker-first sensitivity: 10 static files per human view, 80% browser
        # hits. Each forwarded request adds 1 CPU ms, with no D1 operations.
        extra = 2 * views
        guarded_peak = math.ceil((dynamic + form_gets + extra) / 30 * 2) + daily_fixed
        guarded_price = optional_price(requests + extra, cpu + extra, month_reads, month_writes, queue, storage)
        row = dict(posts_day=posts, views_month=views, bot_pct=25, html_cache_pct=0, static_hit_pct=100,
                   admin_day=admin, cron_day=ticks, peak_multiplier=2, requests_month=requests, cpu_ms_month=cpu,
                   peak_requests_day=per_day, peak_reads_day=reads, peak_writes_day=writes,
                   background_reads_day=background, reads_month=month_reads, writes_month=month_writes,
                   search_form_gets_month=form_gets, write_get_posts_month=60 * posts,
                   search_post_reads=round(search_reads - profile['searchForm']['reads'], 2),
                   index_writes_per_story=round(index_writes, 2), writes_per_story=round(post_writes, 2),
                   db_bytes=storage, total_db_bytes=storage, queue_ops_day=queue, kv_ops=0, r2_ops=0,
                   log_export=0, backup_external=0,
                   binding_limit=first, remaining_pct=round(100 * (1 - ratios[first]), 2),
                   free_estimate='over' if ratios[first] > 1 else 'within',
                   paid_optional_usd=round(paid, 2), monetizable_views=views // 2,
                   populated_peak_reads_day=populated_peak_reads, populated_reads_month=populated_month_reads,
                   populated_free='over' if populated_peak_reads > 5_000_000 or ratios[first] > 1 else 'within',
                   populated_optional_usd=round(populated_paid, 2),
                   worker_first_browser_hit_pct=80, worker_first_extra_requests_month=extra,
                   worker_first_peak_requests_day=guarded_peak, worker_first_cpu_ms_month=cpu + extra,
                   worker_first_free='over' if guarded_peak > 100_000 or ratios[first] > 1 else 'within',
                   worker_first_optional_usd=round(guarded_price, 2))
        # A second, short-text case without the 4x storage stress multiplier.
        observed = math.ceil(storage / 4)
        row.update(short_db_bytes=observed,
                   short_free='over' if max(ratios['reads'], ratios['requests'],
                                            ratios['writes'], observed / 500e6) > 1 else 'within',
                   cron_calls_day=day_on['calls']['per_day'],
                   cron_reads_day=cron_reads, cron_writes_day=cron_writes,
                   discovery_off_reads_day=reads - cron_reads + day_off['reads']['per_day'],
                   discovery_off_writes_day=writes - cron_writes + day_off['writes']['per_day'],
                   optional_queue_ops_day=posts * 3, optional_retry_ops_day=posts * 4,
                   backup_local_bytes=storage, cpu_ms_assumed=5,
                   flat_search_reads=round(scale['rankedPageReads'] / scale['n'], 2))
        for key, value in ratios.items():
            row[key + '_remaining_pct'] = round(100 * (1 - value), 2)
        for method in ('grams', 'gramsPacked', 'packed'):
            extra_storage = grams['extraBytes'] if method.startswith('grams') else 0
            extra_write = grams['plusWrites'] / base['size'] if extra_storage else 0
            volume = math.ceil(growth * (linked['linkedBytes'] - grams['extraBytes'] + extra_storage) * 4)
            per_view = view_reads('detail', search_reads - means['current'] + means[method])
            reads_day = math.ceil(peak * per_view) + background
            reads_30 = math.ceil(dynamic * per_view) + 30 * background
            writes_day = writes + math.ceil(posts * extra_write)
            writes_30 = month_writes + math.ceil(30 * posts * extra_write)
            cost = optional_price(requests, cpu, reads_30, writes_30, queue, volume)
            row.update({method + '_reads_day': reads_day, method + '_writes_day': writes_day,
                        method + '_db_bytes': volume, method + '_optional_usd': round(cost, 2),
                        method + '_monthly_delta_usd': round(cost - paid, 2),
                        method + '_short_free': 'over' if max(reads_day/5e6, writes_day/1e5,
                            ratios['requests'], math.ceil(volume/4)/500e6) > 1 else 'within',
                        method + '_free': 'over' if max(reads_day/5e6, writes_day/1e5,
                             ratios['requests'], volume/500e6) > 1 else 'within'})
        for rpm in (0, .30, .80, 2.50):
            gross = views * .5 * rpm / 1000
            row[f'gross_{rpm:.2f}'] = round(gross, 2)
            row[f'after_optional_host_{rpm:.2f}'] = round(gross - paid, 2)
        rows.append(row)
assert len(rows) == len({(r['posts_day'], r['views_month']) for r in rows}) == 12
assert all(r['gross_0.00'] == 0 and r['after_optional_host_0.00'] == -r['paid_optional_usd']
           and r['peak_writes_day'] >= r['cron_writes_day']
           and r['queue_ops_day'] == 0 and r['grams_reads_day'] <= r['peak_reads_day']
           and r['grams_db_bytes'] > r['db_bytes'] for r in rows)
with (OUT / 'costs.csv').open('w') as out:
    writer = csv.DictWriter(out, fieldnames=rows[0], lineterminator='\n')
    writer.writeheader()
    writer.writerows(rows)
