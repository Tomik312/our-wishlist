#!/usr/bin/env python3
"""Start a disposable local-only native PostgreSQL, exercise independent sessions and destroy only its temp directory."""
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from threading import Barrier
from tempfile import TemporaryDirectory
import json,os,subprocess,sys
if len(sys.argv) not in (3,4) or (len(sys.argv)==4 and sys.argv[3]!='--support-intent'): sys.exit('usage: verify-concurrent.py PG_BIN PG_SHARE [--support-intent]')
support_mode=len(sys.argv)==4
bin,share=map(lambda x:Path(x).resolve(),sys.argv[1:3]); here=Path(__file__).resolve().parent
sqlfile=here/'quota-lab.sql'
def guid(i):return '00000000-0000-4000-8000-%012d'%i
with TemporaryDirectory(prefix='owl-quota-pg-') as name:
 d=Path(name);data=d/'data';sock=d/'sock';sock.mkdir(mode=0o700)
 env={'PATH':str(bin)+':/usr/bin:/bin','HOME':name,'LANG':'C','LC_ALL':'C','TZ':'UTC','PGCONNECT_TIMEOUT':'5'}
 def run(tool,*args,body=None):
  x=subprocess.run([str(bin/tool),*map(str,args)],input=body,text=True,cwd=name,env=env,capture_output=True,timeout=60)
  if x.returncode:raise RuntimeError(tool+' '+(x.stderr[-1500:] or x.stdout[-1500:]))
  return x.stdout.strip()
 run('initdb','-D',data,'-L',share,'--username=postgres','--locale=C','--encoding=UTF8','--auth-local=trust','--auth-host=reject','--no-instructions')
 # Local files only: server has no TCP listener, socket and data paths inside mode 0700 temporary dir.
 with (data/'postgresql.conf').open('a') as f:f.write("\nlisten_addresses = ''\nunix_socket_directories = '%s'\nunix_socket_permissions = 0700\nmax_connections = 40\nshared_buffers = '16MB'\n"%sock)
 def sql(query,database='quota_lab_concurrent'):
  return run('psql','-X','-qAt','--set=ON_ERROR_STOP=1','-h',sock,'-U','postgres','-d',database,body=query)
 started=False
 try:
  try:run('pg_ctl','-D',data,'-l',d/'log','-t','10','-w','start');started=True
  except RuntimeError as err:
   diag=(d/'log').read_text()[-2000:] if (d/'log').exists() else '';raise RuntimeError(str(err)+' '+diag) from err
  sql('CREATE DATABASE quota_lab_concurrent;','postgres');sql('CREATE ROLE quota_edge_fixture NOLOGIN;')
  sql("SET owl.quota_lab='local-synthetic-only';"+sqlfile.read_text())
  assert sql("show listen_addresses;")==''
  def start_threads(actor,nums,support=False):
   barrier=Barrier(len(nums))
   def client(i):
    barrier.wait(timeout=15)
    # Distinct committed transactions overlap: particularly the first actor lock is held for 70ms.
    fn=("quota_lab.prepare_support(%d,'%s',repeat('a',64))" if support else "quota_lab.admit(%d,'support','%s')")%(actor,guid(i))
    ans=sql("set role quota_edge_fixture;begin;select pg_backend_pid()||'|'||decision from "+fn+";select pg_sleep(0.07);commit;").split('|')
    return int(ans[0]),ans[1].strip()
   with ThreadPoolExecutor(max_workers=len(nums)) as pool:out=list(pool.map(client,nums))
   assert len(set(pid for pid,_ in out))==len(nums)
   return [v for _,v in out]
  same=start_threads(710,[1]*10);assert sorted(same)==sorted(['new']+['previous']*9),same
  fresh=start_threads(711,list(range(10)));assert sorted(fresh)==sorted(['new']*3+['limited']*7),fresh
  # A persisted receipt replay after sender process completion cannot take a second admission.
  assert sql("set role quota_edge_fixture;select decision from quota_lab.admit(710,'support','%s');"%guid(1))=='previous'
  # A transaction which never committed cannot consume a quota slot.
  assert sql("set role quota_edge_fixture; begin;select decision from quota_lab.admit(720,'support','%s');rollback;select decision from quota_lab.admit(720,'support','%s');"%(guid(2),guid(2))).splitlines()==['new','new']
  support_result=None
  if support_mode:
   sql("SET owl.quota_lab='local-synthetic-only';"+(here/'support-intent-lab.sql').read_text())
   staged=start_threads(730,[3]*10,True);assert sorted(staged)==sorted(['new']+['unconfirmed']*9),staged
   def as_edge(query):return sql('set role quota_edge_fixture;'+query)
   assert as_edge("select quota_lab.ack_support(730,'%s',repeat('a',64));"%guid(3))=='t'
   assert as_edge("select decision from quota_lab.prepare_support(730,'%s',repeat('a',64));"%guid(3))=='acknowledged'
   assert as_edge("select decision from quota_lab.prepare_support(730,'%s',repeat('b',64));"%guid(3))=='conflict'
   support_result={k:staged.count(k) for k in sorted(set(staged))}
  print(json.dumps({'support_intent_10_separate_sessions':support_result,'engine':run('postgres','--version'),'transport':'private temporary Unix socket only; TCP disabled','sameId_10_separate_sessions':{k:same.count(k) for k in sorted(set(same))},'uniqueIds_10_separate_sessions':{k:fresh.count(k) for k in sorted(set(fresh))},'replayAfterCommit':'previous','rollbackThenRetry':'new','telegram_calls':0},indent=2))
 finally:
  if started:run('pg_ctl','-D',data,'-t','10','-m','fast','-w','stop')
