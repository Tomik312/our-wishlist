#!/usr/bin/env python3
"""Offline PostgreSQL regression lab. Accepts binaries; never accepts a DB URL or credentials."""
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from tempfile import TemporaryDirectory
from threading import Barrier
import json, os, secrets, socket, subprocess, sys
loopback='--loopback-scram' in sys.argv
if loopback:sys.argv.remove('--loopback-scram')
if len(sys.argv) not in (2,3): sys.exit('usage: python3 run-lab.py PG_BIN [PG_SHARE]')
if not __debug__: sys.exit('Do not disable assertions (-O).')
bin=Path(sys.argv[1]).resolve(); share=Path(sys.argv[2]).resolve() if len(sys.argv)==3 else None
here=Path(__file__).resolve().parent
LAB='owl_channel_gate_local_lab'; OWNER='owl_fixture_owner'; SERVICE='owl_fixture_service'
A="'00000000-0000-4000-8000-000000000001'"; A2=A[:-2]+"2'"; B=A[:-2]+"3'"; C=A[:-2]+"4'"
markers=[]
with TemporaryDirectory(prefix='owl-chpg-') as name:
 d=Path(name); data=d/'data'; sock=d/'sock'; sock.mkdir(mode=0o700)
 # No inherited PG*, service file, DSN, local user's psqlrc, TCP or external service.
 env={'HOME':name,'PATH':str(bin)+':/usr/bin:/bin','LC_ALL':'C','TZ':'UTC','PGCONNECT_TIMEOUT':'5'}
 if os.environ.get('LD_LIBRARY_PATH'): env['LD_LIBRARY_PATH']=os.environ['LD_LIBRARY_PATH']
 host,port=str(sock),'5432'
 if loopback:
  with socket.socket() as reserve_port:
   reserve_port.bind(('127.0.0.1',0));port=str(reserve_port.getsockname()[1])
  host='127.0.0.1'; pw=d/'pw'; env['PGPASSWORD']=secrets.token_urlsafe(32)
  pw.touch(mode=0o600);pw.write_text(env['PGPASSWORD']+'\n')
 def run(tool,*args,body=None,expect=None):
  result=subprocess.run([str(bin/tool),*map(str,args)],input=body,text=True,cwd=name,env=env,capture_output=True,timeout=60)
  if expect:
   assert result.returncode and expect in result.stderr, (tool,result.stderr,result.stdout)
  elif result.returncode:
   raise RuntimeError(tool+': '+result.stderr[-1100:]+' '+(d/'log').read_text()[-1200:] if (d/'log').exists() else result.stderr)
  return result.stdout.strip()
 def sql(q,db=LAB,expect=None):
  return run('psql','-X','-qAt','--set=ON_ERROR_STOP=1','-h',host,'-p',port,'-U','postgres','-d',db,body=q,expect=expect)
 def svc(expr):
  return sql('SET ROLE '+SERVICE+';SELECT '+expr+';')
 def par(expr):
  gate=Barrier(6)
  def one(_):
   gate.wait(timeout=10)
   return sql('SET ROLE '+SERVICE+';BEGIN;SELECT coalesce(('+expr+")::text,'-'); SELECT pg_sleep(0.06); COMMIT;")
  with ThreadPoolExecutor(max_workers=6) as pool: return list(pool.map(one,range(6)))
 def reserve(s=A,g=1):return svc(f"owl_fixture.reserve({s},-900001,{g})")
 def finish(t,obs='member',s=A,g=1,until='NULL'):
  return svc(f"owl_fixture.finish({s},-900001,{g},'{t}','{obs}',{until})")
 def read(s=A,g=1):return svc(f"owl_fixture.read_marker({s},-900001,{g})")
 def revoke(s=A,g=1):return svc(f"owl_fixture.revoke_observation({s},-900001,{g})")
 def begin(slot='subscribed',g=1):
  return svc(f"public.owl_stage_member_begin('{slot}',-900001,{g},repeat('a',64),repeat('b',64))")
 def claim(t,tag='c',slot='subscribed',g=1):
  return svc(f"public.owl_stage_member_claim('{slot}',-900001,{g},'{t}',repeat('{tag}',64))")
 def consume(t,slot='subscribed',g=1,b='a'):
  return svc(f"public.owl_stage_member_consume('{slot}',-900001,{g},'{t}',repeat('{b}',64))")
 guard=f"SET ROLE {OWNER}; SET owl.channel_gate_lab='local-synthetic-only';"
 def own(q):return sql(guard+q)
 run('initdb','-D',data,*(['-L',share] if share else []),'--username=postgres','--locale=C','--encoding=UTF8',
     *(['--auth-local=reject','--auth-host=scram-sha-256','--pwfile',pw] if loopback else ['--auth-local=trust','--auth-host=reject']),'--no-instructions')
 # A private directory plus UDS-only binds; no other OS account can connect. Local non-root user required.
 assert "'" not in str(sock)
 with (data/'postgresql.conf').open('a') as f:
  f.write(("\nlisten_addresses='127.0.0.1'\nport=%s\nunix_socket_directories=''\n"%port) if loopback else ("\nlisten_addresses=''\nunix_socket_directories='%s'\nunix_socket_permissions=0700\n"%sock))
 started=False
 try:
  run('pg_ctl','-D',data,'-l',d/'log','-t','10','-w','start');started=True
  sql(f'CREATE ROLE {OWNER} NOLOGIN; CREATE ROLE {SERVICE} NOLOGIN; CREATE ROLE owl_fixture_anon NOLOGIN; CREATE ROLE owl_fixture_authenticated NOLOGIN; CREATE DATABASE {LAB} OWNER {OWNER};','postgres')
  if loopback: assert sql("SHOW listen_addresses;")=="127.0.0.1" and sql("SHOW unix_socket_directories;")==""
  else: assert sql("SELECT current_setting('listen_addresses')='' AND current_setting('unix_socket_directories')='"+str(sock)+"';")=='t'
  for file in ('gate-lab.sql','challenge-lab.sql'):
   body=(here/file).read_text()
   sql(f'SET ROLE {OWNER};'+body,expect='disposable local fixture harness')
   own(body)
  for role in ('owl_fixture_anon','owl_fixture_authenticated'):
   for q in (f"SELECT owl_fixture.read_marker({A},-900001,1)","SELECT * FROM owl_fixture.marker",
             f"SELECT owl_fixture.reserve({A},-900001,1)","SELECT * FROM owl_stage_member_private.slots"):
    sql(f'SET ROLE {role};'+q,expect='permission denied')
  for q in ('SELECT * FROM owl_fixture.subject','UPDATE owl_fixture.policy SET generation=2',
            'SELECT * FROM owl_stage_member_private.slots',f'SELECT owl_fixture.lock_subject({A},-900001,1)'):
   sql(f'SET ROLE {SERVICE};'+q,expect='permission denied')
  markers.append('private schema; both ordinary roles denied, service has RPCs only')
  assert read()=='' and reserve(C)=='' and read(C)=='' and svc(f'owl_fixture.reserve({A},-900002,1)')==''
  same=par(f'owl_fixture.reserve({A},-900001,1)')
  assert same.count('-')==5,same
  t=next(x for x in same if x!='-')
  assert finish(t,s=B)=='f' and finish(t,s=A2)=='t' and finish(t)=='f' and read(A2)=='synthetic-only'
  assert own("SELECT lease_until-lease_from=interval '30 seconds' FROM owl_fixture.subject WHERE actor=11;")=='t'
  assert finish(reserve(B),s=B)=='t' and read(B)==''
  markers.append('six concurrent reservations -> one ticket; test binding, session sharing and independent entitlement')
  for deny in ['not_member','unavailable','disabled','unknown']:
   assert finish(reserve())=='t' and read()=='synthetic-only'
   assert finish(reserve(),deny)=='f' and read(A2)==''
  t=reserve(); assert finish(t,until="clock_timestamp()-interval '1 second'")=='f'
  for bad in ("'infinity'","'-infinity'"):
   assert finish(reserve(),until=bad)=='f' and read()==''
  assert finish(reserve(),until="clock_timestamp()+interval '200 ms'")=='t'
  sql("SELECT pg_sleep(0.25);")
  assert read()==''
  t=reserve()
  own("UPDATE owl_fixture.subject SET started_at=clock_timestamp()-interval '7s',deadline=clock_timestamp()-interval '2s' WHERE actor=11;")
  fresh=reserve()
  assert fresh and t!=fresh and finish(t)=='f' and finish(fresh)=='t'
  # Native expiry was exercised above; aging pending rows as fixture owner avoids 5s sleeps.
  markers.append('strict outcomes, 30s fixed ceiling, upstream expiry, expired/replaced requests')
  for _ in range(3):
   assert finish(reserve())=='t'
   t=reserve()
   gate=Barrier(2)
   def compete(f):gate.wait(timeout=5);return f()
   with ThreadPoolExecutor(max_workers=2) as pool:
    list(pool.map(compete,[lambda: finish(t),lambda: revoke(A2)]))
   assert read()=='' and read(A2)=='' and finish(t)=='f'
  markers.append('three independent-session finish/revoke races; no later restoration')
  assert not begin('other')
  assert not svc("public.owl_stage_member_begin('subscribed',-900001,1,'bad',repeat('b',64))")
  issued=par("public.owl_stage_member_begin('subscribed',-900001,1,repeat('a',64),repeat('b',64))")
  assert issued.count('-')==5
  c=next(x for x in issued if x!='-')
  assert consume(c,'unsubscribed')=='' and consume(c,b='c')=='' and begin()==''
  doubled=par("public.owl_stage_member_consume('subscribed',-900001,1,'%s',repeat('a',64))"%c)
  assert doubled.count('-')==5 and consume(c)==''
  obj=json.loads(next(x for x in doubled if x!='-'))
  assert obj['nonceHash']=='b'*64 and obj['expiresAt']-obj['issuedAt']==180 and obj['channel']=='-900001'
  other=begin('unsubscribed')
  assert claim(other,slot='unsubscribed')=='f' and consume(other,'unsubscribed')
  gate=Barrier(2)
  def claim_race(args):
   gate.wait(timeout=5);return claim(args[0],'c',args[1])
  with ThreadPoolExecutor(max_workers=2) as pool:
   outcomes=list(pool.map(claim_race,[(c,'subscribed'),(other,'unsubscribed')]))
  assert sorted(outcomes)==['f','t']
  # Deterministic fixtures for subsequent tests. Start a fresh claim scenario locally;
  # ordinary and service roles cannot update the slots table; this is the fixture owner.
  own("UPDATE owl_stage_member_private.slots SET tag=NULL;")
  c=begin()
  assert consume(c) and claim(c)=='t' and claim(c)=='f'
  c=begin('unsubscribed')
  assert consume(c,'unsubscribed') and claim(c,slot='unsubscribed')=='f' 
  c=begin('unsubscribed')
  assert consume(c,'unsubscribed') and claim(c,'d','unsubscribed')=='t'
  c=begin()
  assert consume(c) and claim(c,'e')=='f'
  c=begin()
  assert consume(c) and claim(c)=='t'
  c=begin('unsubscribed')
  own("UPDATE owl_stage_member_private.slots SET expires=clock_timestamp()-interval '1s' WHERE slot='unsubscribed';")
  assert consume(c,'unsubscribed')=='' and begin('unsubscribed')
  assert own("SELECT count(*) FROM owl_stage_member_private.slots;")=='2'
  assert not svc("public.owl_stage_member_begin('subscribed',-900002,1,repeat('a',64),repeat('b',64))")
  sql("SET ROLE owl_fixture_anon;SELECT public.owl_stage_member_begin('subscribed',-900001,1,repeat('a',64),repeat('b',64));",expect='permission denied')
  markers.append('two bounded challenge slots, 180s deadline, invalid bind rejected, six consumers -> one success, two distinct immutable HMAC claims')
  assert finish(reserve())=='t'
  old=reserve(); c=begin()
  own('UPDATE owl_fixture.policy SET generation=2;')
  assert read(A,1)=='' and read(A,2)=='' and finish(old,g=1)=='f' and finish(old,g=2)=='f'
  assert consume(c,g=2)=='' and not begin(g=2)
  assert svc('public.owl_stage_member_cleanup()')=='0'
  own("UPDATE owl_stage_member_private.pilot SET expires=clock_timestamp()-interval '1s';")
  assert svc('public.owl_stage_member_cleanup()')=='2'
  assert svc('public.owl_stage_member_cleanup()')=='0' and consume(c)=='' and not begin() and claim(c)=='f'
  assert own("SELECT count(*) FROM owl_stage_member_private.slots WHERE tag IS NOT NULL OR ticket IS NOT NULL;")=='0'
  assert finish(reserve(g=2),g=2)=='t' and read(A,2)=='synthetic-only'
  sql(guard+'UPDATE owl_fixture.policy SET generation=1;',expect='generation must increase')
  markers.append('policy rotation invalidates leases and pending responses; challenge pilot time bound and channel pin')
  print(json.dumps({'engine':run('postgres','--version'),'checks':markers,'network':('ephemeral SCRAM-authenticated IPv4 loopback; no external listener' if loopback else 'private Unix socket only; no TCP'),'external_requests':0,'actual_user_data':False},indent=2))
 finally:
  if started:run('pg_ctl','-D',data,'-w','-m','fast','stop')
