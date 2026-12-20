"""Scenario model, separate from live usage or invoices. Reuses measured lab counters."""
from pathlib import Path
import csv
import json
import math

OUT=Path(__file__).resolve().parents[2]/'docs/delivery/cloudflare'
scale=json.loads((OUT/'scale.json').read_text())[-1]
load=json.loads((OUT/'load.json').read_text())['output']
base={r['name']:r['reads'] for r in load}
# 2% searches. Deliberately conservative: full result set, no top-k savings.
reads_per_view=.22*base['feed']+.11*base['category']+.65*base['detail']+.02*scale["pageReads"]/sum(scale['calls'])
rows=[]
for posts in [75,100]:
    for views in [10000,100000,500000,1000000,5000000,10000000]:
        dynamic=math.ceil(views*1.25)
        admin=200
        ticks=1440
        peak=math.ceil(dynamic/30*2)
        per_day=peak+admin+ticks
        requests=dynamic+30*(admin+ticks)
        cpu=requests*5
        background=admin*30+ticks*2+posts*20
        reads=math.ceil(peak*reads_per_view)+background
        writes=math.ceil(peak*.15)+posts*(scale['written']//scale['added']+10)+admin
        queue=posts*3
        storage=math.ceil((100000+posts*30)*scale['bytes']/scale['size']*4)
        ratios={'requests':per_day/100000,'reads':reads/5000000,'writes':writes/100000,'queue':queue/10000,
                'single_db':storage/500000000,'account_db':storage/5000000000}
        first=max(ratios,key=ratios.get)
        month_reads=math.ceil(dynamic*reads_per_view)+30*background
        month_writes=math.ceil(dynamic*.15)+30*(posts*16+admin)
        paid=(5+max(0,requests-10000000)*.30/1e6+max(0,cpu-30000000)*.02/1e6+
              max(0,month_reads-25e9)*.001/1e6+max(0,month_writes-50e6)/1e6+
              max(0,queue*30-1e6)*.4/1e6+max(0,storage/1e9-5)*.75)
        # Sensitivity if the lab worker-first guard is retained in staging.
        # Ten static objects per human view, eight fetched from browser cache.
        # Each forwarded request is modelled at 1 CPU ms, with no D1 calls.
        extra=2*views
        guarded_peak=math.ceil((dynamic+extra)/30*2)+admin+ticks
        guarded_price=paid+(
            (max(0,requests+extra-10000000)-max(0,requests-10000000))*.30/1e6+
            (max(0,cpu+extra-30000000)-max(0,cpu-30000000))*.02/1e6)
        row=dict(posts_day=posts,views_month=views,bot_pct=25,html_cache_pct=0,static_hit_pct=100,
                 admin_day=admin,cron_day=ticks,peak_multiplier=2,requests_month=requests,cpu_ms_month=cpu,
                 peak_requests_day=per_day,peak_reads_day=reads,peak_writes_day=writes,background_reads_day=background,
                 db_bytes=storage,total_db_bytes=storage,queue_ops_day=queue,kv_ops=0,r2_ops=0,log_export=0,backup_external=0,
                 binding_limit=first,remaining_pct=round(100*(1-ratios[first]),2),free_estimate='over' if ratios[first]>1 else 'within',
                 paid_optional_usd=round(paid,2),monetizable_views=views//2,
                 worker_first_browser_hit_pct=80,worker_first_extra_requests_month=extra,
                 worker_first_peak_requests_day=guarded_peak,worker_first_cpu_ms_month=cpu+extra,
                 worker_first_free='over' if guarded_peak>100000 or ratios[first]>1 else 'within',
                 worker_first_optional_usd=round(guarded_price,2))
        for rpm in [0,.30,.80,2.50]:
            gross=views*.5*rpm/1000
            row[f'gross_{rpm:.2f}']=round(gross,2)
            row[f'after_optional_host_{rpm:.2f}']=round(gross-paid,2)
        rows.append(row)
with (OUT/'costs.csv').open('w') as out:
    writer=csv.DictWriter(out,fieldnames=rows[0],lineterminator='\n')
    writer.writeheader()
    writer.writerows(rows)
