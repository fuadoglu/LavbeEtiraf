"""Host user+system CPU includes Node, fixture startup, workerd and benchmark driver."""
import resource
import subprocess
import json
from isolated import ROOT

base = ROOT/'cloudflare'
subprocess.run(['node_modules/.bin/tsx','bench/load.ts'],cwd=base,check=True)
usage = resource.getrusage(resource.RUSAGE_CHILDREN)
target = base/'.generated/load.json'
report = json.loads(target.read_text())
report['process_cpu_ms'] = round(1000*(usage.ru_utime+usage.ru_stime))
target.write_text(json.dumps(report,indent=2)+'\n')
