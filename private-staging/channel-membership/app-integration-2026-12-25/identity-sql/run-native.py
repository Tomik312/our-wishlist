#!/usr/bin/env python3
"""Native local isolated PostgreSQL only. No Supabase DSN, external tool or user data."""
from pathlib import Path
from tempfile import TemporaryDirectory
from concurrent.futures import ThreadPoolExecutor
from threading import Barrier
import socket, subprocess, os, sys, json, secrets, time
here=Path(__file__).resolve().parent
bin=Path(sys.argv[1]).resolve(); share=Path(sys.argv[2]).resolve()
CH=-1002290321735
def uid(n): return "00000000-0000-4000-8000-%012d"%n
A,A2,B,C,D=map(uid,[11,12,13,14,15])
SA,SA2,SB,SC,SD=map(uid,[101,102,103,104,105])
def q(v):
 if v is None:return "NULL"
 if isinstance(v,int):return str(v)
 return "'"+v.replace("'","''")+"'"
checks=[]
with TemporaryDirectory(prefix='owl-appgate-local-') as name:
 d=Path(name); data=d/'data'; pw=d/'pw'
 with socket.socket() as hold:
  hold.bind(('127.0.0.1',0));port=str(hold.getsockname()[1])
 env={'HOME':name,'PATH':str(bin)+':/usr/bin:/bin','LC_ALL':'C','TZ':'UTC','PGCONNECT_TIMEOUT':'5','PGPASSWORD':secrets.token_urlsafe(32)}
 if os.environ.get('LD_LIBRARY_PATH'):env['LD_LIBRARY_PATH']=os.environ['LD_LIBRARY_PATH']
 pw.touch(mode=0o600);pw.write_text(env['PGPASSWORD']+'\n')
 def run(tool,*args,body=None,expect=None):
  result=subprocess.run([str(bin/tool),*map(str,args)],input=body,text=True,cwd=name,env=env,capture_output=True,timeout=60)
  if expect: assert result.returncode and expect in result.stderr,(tool,result.stderr,result.stdout)
  elif result.returncode:raise RuntimeError(tool+': '+result.stderr[-3000:]+(' LOG:'+ (d/'log').read_text()[-1500:] if (d/'log').exists() else ''))
  return result.stdout.strip()
 def sql(body,expect=None):return run('psql','-X','-qAt','--set=ON_ERROR_STOP=1','-h','127.0.0.1','-p',port,'-U','postgres','-d','postgres',body=body,expect=expect)
 def svc(name,*args):
  raw=sql('SET ROLE service_role; SELECT public.'+name+'('+','.join(map(q,args))+');')
  return json.loads(raw) if raw else None
 def claim(u,s,**changes):
  return {**{'iss':'https://sjdypwutolbovmjkmcas.supabase.co/auth/v1','sub':u,'session_id':s,'aud':'authenticated','role':'authenticated','is_anonymous':True,'exp':int(time.time())+600},**changes}
 def admitted(u,s,**changes):
  raw=sql('BEGIN READ ONLY; SET LOCAL ROLE authenticated; SET LOCAL request.jwt.claims='+q(json.dumps(claim(u,s,**changes)))+'; SELECT owl_app_gate_private.has_admission(); COMMIT;')
  return raw=='t'
 def authuser(u,s):
  sql(f'INSERT INTO auth.users VALUES({q(u)},\'authenticated\',true,NULL,NULL); INSERT INTO auth.sessions(id,user_id) VALUES({q(s)},{q(u)});')
 def bind(u,s,tg,receipt,authdate=None):
  return svc('owl_app_gate_bind',u,s,tg,receipt,authdate if authdate is not None else int(time.time()))
 def reserve(b,gen=2,channel=CH,fresh=300000,timeout=5000):
  return svc('owl_app_gate_reserve',b['sessionId'],b['actorKey'],b['bindingVersion'],channel,gen,fresh,timeout)
 def finish(b,t,outcome='member',upstream=None,gen=2,start=None):
  return svc('owl_app_gate_finish',b['sessionId'],b['actorKey'],b['bindingVersion'],CH,gen,300000,t['id'],start if start is not None else t['startedAtMs'],t['deadlineAtMs'],outcome,upstream)
 def status(u,s,gen=2,channel=CH,fresh=300000):return svc('owl_app_gate_status',u,s,channel,gen,fresh)
 def check_no(b,t,**kwargs):assert finish(b,t,**kwargs)=={'applied':False,'leaseUntilMs':None}
 def gap():time.sleep(2.07)
 run('initdb','-D',data,'-L',share,'--username=postgres','--locale=C','--encoding=UTF8','--auth-local=reject','--auth-host=scram-sha-256','--pwfile',pw,'--no-instructions')
 with (data/'postgresql.conf').open('a') as f:f.write(f"\nlisten_addresses='127.0.0.1'\nport={port}\nunix_socket_directories=''\n")
 started=False
 try:
  run('pg_ctl','-D',data,'-l',d/'log','-t','10','-w','start');started=True
  assert sql('SHOW listen_addresses;')=='127.0.0.1' and sql('SHOW unix_socket_directories;')==''
  migration=(here/'app-gate-stage.sql').read_text();activation=(here/'activate-stage-only.sql').read_text()
  sql(migration,expect='Stage fingerprint mismatch')
  sql((here/'bootstrap-fixture.sql').read_text())
  sql('UPDATE owl_stage_member_private.pilot SET channel=-1;')
  sql(migration,expect='Stage baseline changed')
  assert sql("SELECT to_regnamespace('owl_app_gate_private') IS NULL;")=='t'
  sql(f'UPDATE owl_stage_member_private.pilot SET channel={CH};')
  sql(migration)
  patch=(here/'harden-bind-race-stage.sql').read_text()
  sql(patch)
  sql(patch,expect='Stage bind hardening baseline mismatch')
  assert sql("SELECT mode||':'||generation FROM owl_app_gate_private.policy;")=='locked:1'
  assert sql('SELECT count(*) FROM owl_app_gate_private.bindings;')=='0'
  assert not admitted(A,SA) and bind(A,SA,111,'a'*64) is None
  sql('SET ROLE authenticated; SELECT * FROM owl_app_gate_private.policy;',expect='permission denied')
  sql('SET ROLE authenticated; SELECT public.owl_app_gate_status(NULL,NULL,NULL,NULL,NULL);',expect='permission denied')
  sql('SET ROLE anon; SELECT owl_app_gate_private.has_admission();',expect='permission denied')
  sql('SET ROLE service_role; SELECT * FROM owl_app_gate_private.receipts;',expect='permission denied')
  sql(activation,expect='Stage app-path or realtime publication guard missing')
  # Synthetic install markers only; the separate composed fixture tests actual app SQL.
  for table,label in [('wishlist_rooms','rooms'),('wishlist_members','members'),('wishlist_items','items')]:
   sql(f'ALTER TABLE public.{table} ENABLE ROW LEVEL SECURITY; CREATE POLICY owl_strict_channel_{label} ON public.{table} AS RESTRICTIVE FOR ALL TO authenticated USING((SELECT owl_app_gate_private.has_admission())) WITH CHECK((SELECT owl_app_gate_private.has_admission()));')
  sql("CREATE FUNCTION public.owl_app_gate_snapshot(uuid) RETURNS jsonb LANGUAGE sql VOLATILE SECURITY INVOKER AS $$ SELECT jsonb_build_object('allowed',owl_app_gate_private.has_admission()) $$; REVOKE ALL ON FUNCTION public.owl_app_gate_snapshot(uuid) FROM PUBLIC,anon,service_role; GRANT EXECUTE ON FUNCTION public.owl_app_gate_snapshot(uuid) TO authenticated;")
  sql('CREATE PUBLICATION fixture_unprotected FOR TABLE public.wishlist_items;')
  sql(activation,expect='Stage app-path or realtime publication guard missing')
  sql('DROP PUBLICATION fixture_unprotected;')
  sql(activation)
  assert sql("SELECT mode||':'||generation FROM owl_app_gate_private.policy;")=='required:2'
  assert sql('SELECT count(*) FROM auth.users;')=='1'
  checks.append('exact stage fingerprint rejects wrong target/baseline; exact guarded bind follow-up only locked/empty, rejects reapply; locked until app-policy/snapshot/no-publication guards; ACL isolation; owner untouched')
  for u,s in [(A,SA),(A2,SA2),(B,SB),(C,SC),(D,SD)]:authuser(u,s)
  now=int(time.time())
  # Force two distinct Telegram identities racing for one previously unbound
  # UID: first transaction holds actor-table lock while second reaches it.
  sa_race=uid(106)
  sql(f'INSERT INTO auth.sessions(id,user_id) VALUES({q(sa_race)},{q(A)});')
  first=subprocess.Popen([str(bin/'psql'),'-X','-qAt','--set=ON_ERROR_STOP=1','-h','127.0.0.1','-p',port,'-U','postgres','-d','postgres'],stdin=subprocess.PIPE,stdout=subprocess.PIPE,stderr=subprocess.PIPE,text=True,env=env,cwd=name)
  try:
   first.stdin.write(f"SET ROLE service_role;BEGIN;SELECT public.owl_app_gate_bind({q(A)},{q(SA)},111,{q('a'*64)},{now});\n");first.stdin.flush()
   ba=json.loads(first.stdout.readline().strip());assert ba
   with ThreadPoolExecutor(max_workers=1) as pool:
    second=pool.submit(lambda:bind(A,sa_race,333,'e'*64,now))
    time.sleep(.15); assert not second.done()
    first.stdin.write('COMMIT;\n');first.stdin.flush()
    assert second.result(5) is None
  finally:
   first.stdin.close();first.wait(timeout=5)
  assert ba==bind(A,SA,111,'a'*64,now)
  assert sql('SELECT count(*) FROM owl_app_gate_private.actors;')=='1'
  assert sql("SELECT count(*) FROM owl_app_gate_private.receipts WHERE digest=repeat('e',64);")=='0'
  assert bind(A2,SA2,111,'a'*64,now) is None
  assert bind(B,SB,111,'e'*64,now-301) is None
  b2=bind(A2,SA2,111,'b'*64,now); bb=bind(B,SB,222,'c'*64,now)
  assert b2['actorKey']==ba['actorKey'] and ba['actorKey']!=bb['actorKey']
  assert bind(D,SD,333,'f'*64,now) is None
  assert sql('SELECT count(*) FROM owl_app_gate_private.actors;')=='2'
  assert sql("SELECT count(*) FROM owl_app_gate_private.receipts WHERE digest=repeat('f',64);")=='0'
  assert sql('SELECT count(*) FROM public.wishlist_device_identities;')=='0'
  assert not admitted(A,SA) and not admitted(A2,SA2) and not admitted(B,SB)
  assert not admitted(A,SA,sub='not-a-uuid') and not admitted(A,SA,is_anonymous='true')
  assert status(A,SA)=={'status':'unavailable'}
  checks.append('signed receipt tuple immutable; replay/stale first proof denied; finite two-actor cap with same-UID concurrent conflicting bind denied before receipt/actor; independent same-actor sessions; no initial legacy metadata')
  assert reserve(ba,gen=1) is None and reserve(ba,channel=-9) is None and reserve(ba,fresh=1000) is None
  t=reserve(ba);assert t and t['deadlineAtMs']-t['startedAtMs']==5000
  assert reserve(b2) is None
  check_no(b2,t);check_no(ba,t,start=t['startedAtMs']-1)
  assert sql('SELECT count(*) FROM public.wishlist_device_identities;')=='0'
  good=finish(ba,t);assert good=={'applied':True,'leaseUntilMs':t['startedAtMs']+300000}
  check_no(ba,t)
  assert admitted(A,SA) and admitted(A2,SA2) and not admitted(B,SB)
  assert sql('SELECT count(*) FROM public.wishlist_device_identities WHERE telegram_id=111;')=='2'
  # A newly bound device does not auto-admit from a prior shared lease until a new
  # confirmed positive writes its matching legacy identity.
  da=bind(D,SD,111,'f'*64,now);assert da and da['actorKey']==ba['actorKey']
  assert not admitted(D,SD) and status(D,SD)=={'status':'unavailable'}
  assert sql(f'SELECT count(*) FROM public.wishlist_device_identities WHERE user_id={q(D)};')=='0'
  assert not admitted(A,SA2) and not admitted(A,SA,iss='https://wrong.invalid/auth/v1') and not admitted(A,SA,exp=int(time.time())-1)
  assert status(A2,SA2)=={'status':'member','expiresAtMs':good['leaseUntilMs']}
  assert status(A2,SA2,gen=1)==status(A2,SA2,channel=-9)==status(A2,SA2,fresh=1000)=={'status':'unavailable'}
  assert reserve(b2) is None # per-account cooldown
  gap();t2=reserve(b2);assert t2
  assert finish(b2,t2,'unavailable')==good
  assert status(A,SA)=={'status':'member','expiresAtMs':good['leaseUntilMs']}
  gap();t3=reserve(b2);assert t3
  assert finish(b2,t3,'not_member')=={'applied':True,'leaseUntilMs':None}
  assert not admitted(A,SA) and not admitted(A2,SA2) and not admitted(D,SD) and status(A,SA)=={'status':'not_member'}
  assert sql('SELECT count(*) FROM public.wishlist_device_identities WHERE telegram_id=111;')=='2'
  checks.append('native CAS scope/version/time, cross-device shared lease, 5min from begin, two-second cooldown, transient exact expiry, explicit account-wide revoke; positive-only matched legacy metadata and status exact config')
  gap();t=reserve(ba);up=int(time.time()*1000)+350
  assert finish(ba,t,upstream=up)=={'applied':True,'leaseUntilMs':up}
  assert admitted(A,SA) and admitted(D,SD);assert sql('SELECT count(*) FROM public.wishlist_device_identities WHERE telegram_id=111;')=='3';time.sleep(.4);assert not admitted(A,SA) and status(A,SA)=={'status':'unavailable'}
  gap();t=reserve(ba);assert finish(ba,t)['applied']
  # A verified identity switch revokes only the originating binding, not legitimate A2.
  assert bind(A,SA,999,'9'*64) is None
  assert not admitted(A,SA) and admitted(A2,SA2)
  assert bind(A,SA,111,'a'*64,now) is None
  sql(f'UPDATE auth.users SET banned_until=now()+interval \'1 hour\' WHERE id={q(A2)};')
  assert not admitted(A2,SA2)
  sql(f'UPDATE auth.users SET banned_until=now()-interval \'1 second\' WHERE id={q(A2)};')
  assert admitted(A2,SA2)
  sql(f'UPDATE auth.sessions SET not_after=now()-interval \'1 second\' WHERE id={q(SA2)};')
  assert not admitted(A2,SA2)
  sql(f'UPDATE auth.sessions SET not_after=NULL WHERE id={q(SA2)};')
  assert admitted(A2,SA2)
  sql(f"UPDATE owl_app_gate_private.actor_state SET lease_from_ms=lease_from_ms+100000,lease_until_ms=lease_until_ms+100000 WHERE actor_key={q(b2['actorKey'])} AND generation=2;")
  assert not admitted(A2,SA2) and status(A2,SA2)=={'status':'unavailable'}
  sql(f"UPDATE owl_app_gate_private.actor_state SET lease_from_ms=lease_from_ms-100000,lease_until_ms=lease_until_ms-100000 WHERE actor_key={q(b2['actorKey'])} AND generation=2;")
  assert admitted(A2,SA2)
  checks.append('actual time expiry, stricter upstream cap, future-clock lower bound, changed identity revokes current session, future ban denies and expired ban allows, timebox/JWT denied')
  # Different account: concurrent reserve across independently bound same actor sessions.
  bc=bind(C,SC,222,'d'*64);assert bc['actorKey']==bb['actorKey']
  gate=Barrier(2)
  def compete(b):gate.wait(timeout=3);return reserve(b)
  with ThreadPoolExecutor(max_workers=2) as pool:
   results=list(pool.map(compete,[bb,bc]))
  assert sum(t is not None for t in results)==1
  winning=bb if results[0] else bc; ticket=results[0] or results[1]
  sql(f'DELETE FROM auth.sessions WHERE id={q(winning["sessionId"])};')
  check_no(winning,ticket)
  assert not admitted(B,SB) and not admitted(C,SC)
  # Previous signed receipt may not rebind after session removal even same reused UUID.
  u=B if winning==bb else C; sid=SB if winning==bb else SC; receipt='c'*64 if winning==bb else 'd'*64
  sql(f'INSERT INTO auth.sessions(id,user_id) VALUES({q(sid)},{q(u)});')
  assert bind(u,sid,222,receipt,now) is None
  checks.append('native concurrent reserve exactly one ticket, revoked Auth session rejects outstanding positive, replaced sid cannot replay')
  gap();t=reserve(b2);assert t
  sql("UPDATE owl_app_gate_private.policy SET mode='locked',channel_id=NULL,generation=3;")
  check_no(b2,t);assert not admitted(A2,SA2) and status(A2,SA2)=={'status':'unavailable'}
  sql("UPDATE owl_app_gate_private.policy SET mode='required',channel_id="+str(CH)+",generation=4;")
  assert not admitted(A2,SA2)
  t=reserve(b2,gen=4);assert t
  assert finish(b2,t,gen=4)['applied'] and admitted(A2,SA2)
  assert status(A2,SA2,gen=2)=={'status':'unavailable'} and status(A2,SA2,gen=4)['status']=='member'
  sql("UPDATE owl_app_gate_private.policy SET freshness_ms=299999;",expect='policy generation must advance')
  assert sql('SELECT count(*) FROM owl_owner_native_gate.binding;')=='0'
  assert sql('SELECT count(*) FROM owl_stage_member_private.slots;')=='2'
  checks.append('policy generation/locked fence every existing lease/ticket; no diagnostic schema or wishlist room/member/item mutation; expected positive-only identity metadata')
  print(json.dumps({'engine':run('postgres','--version'),'checks':checks,'database':'disposable synthetic','transport':'SCRAM loopback only','actual_supabase_access':False,'external_requests':0},indent=2))
 finally:
  if started:run('pg_ctl','-D',data,'-w','-m','fast','stop')
