#!/usr/bin/env python3
"""Source-only PostgreSQL fixture; no DSN, local ephemeral cluster only."""
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from tempfile import TemporaryDirectory
from threading import Barrier, Event
import json, os, secrets, socket, subprocess, sys
loopback='--loopback-scram' in sys.argv
if loopback:sys.argv.remove('--loopback-scram')
if len(sys.argv) not in (2,3) or not __debug__:sys.exit('usage: python3 run-path-lab.py PG_BIN [PG_SHARE] [--loopback-scram]')
bin=Path(sys.argv[1]).resolve(); share=Path(sys.argv[2]).resolve() if len(sys.argv)==3 else None
here=Path(__file__).resolve().parent
LAB='owl_channel_gate_local_lab'; OWNER='owl_fixture_owner'; SERVICE='owl_fixture_service'; AUTH='owl_fixture_authenticated'; ANON='owl_fixture_anon'
def uid(n):return "'00000000-0000-4000-8000-%012d'"%n
A,A2,B,C,D=map(uid,[1,2,3,4,5]); PAIR,OTHER=map(uid,[100001,100002]); ITEM,OTHER_ITEM,ARCHIVE_ITEM,NEW_ITEM=map(uid,[200001,200002,200003,200004]); ENTRY,NEW_ENTRY=map(uid,[300001,300002])
checks=[]
with TemporaryDirectory(prefix='owl-chpath-') as name:
 d=Path(name); data=d/'data'; sock=d/'sock'; sock.mkdir(mode=0o700); host,port=str(sock),'5432'
 env={'HOME':name,'PATH':str(bin)+':/usr/bin:/bin','LC_ALL':'C','TZ':'UTC','PGCONNECT_TIMEOUT':'5'}
 if os.environ.get('LD_LIBRARY_PATH'):env['LD_LIBRARY_PATH']=os.environ['LD_LIBRARY_PATH']
 if loopback:
  with socket.socket() as reserve_port:
   reserve_port.bind(('127.0.0.1',0));port=str(reserve_port.getsockname()[1])
  host='127.0.0.1'; pw=d/'pw'; env['PGPASSWORD']=secrets.token_urlsafe(32)
  pw.touch(mode=0o600);pw.write_text(env['PGPASSWORD']+'\n')
 def run(tool,*args,body=None,expect=None):
  result=subprocess.run([str(bin/tool),*map(str,args)],input=body,text=True,cwd=name,env=env,capture_output=True,timeout=60)
  if expect: assert result.returncode and expect in result.stderr,(tool,result.stderr,result.stdout)
  elif result.returncode:raise RuntimeError(tool+': '+result.stderr[-1100:]+(' '+(d/'log').read_text()[-1200:] if (d/'log').exists() else ''))
  return result.stdout.strip()
 def sql(q,db=LAB,expect=None):
  return run('psql','-X','-qAt','--set=ON_ERROR_STOP=1','-h',host,'-p',port,'-U','postgres','-d',db,body=q,expect=expect)
 def svc(expr):return sql('SET ROLE '+SERVICE+';SELECT '+expr+';')
 def reserve(s=A,g=1,ch=-900001):return svc(f"owl_fixture.reserve({s},{ch},{g})")
 def finish(t,obs='member',s=A,g=1,until='NULL',ch=-900001):return svc(f"owl_fixture.finish({s},{ch},{g},'{t}','{obs}',{until})")
 def revoke(s=A,g=1,ch=-900001):return svc(f"owl_fixture.revoke_observation({s},{ch},{g})")
 def client(q,s=A,role=AUTH,expect=None):return sql(f'SET ROLE {role}; SET owl.fixture_verified_uid={s};'+q,expect=expect)
 def expr(x,s=A):return client('SELECT '+x+';',s)
 G=f"SET ROLE {OWNER}; SET owl.channel_gate_lab='local-synthetic-only';"
 def own(q):return sql(G+q)
 def rows(s,table='items'):return client('SELECT count(*) FROM owl_fixture_data.'+table+';',s)
 def admitted(s):return expr('owl_fixture_access.has_admission()',s)
 def state():return own("SELECT jsonb_build_array((SELECT count(*) FROM owl_fixture_data.rooms),(SELECT count(*) FROM owl_fixture_data.members),(SELECT jsonb_agg(to_jsonb(i) ORDER BY i.id) FROM owl_fixture_data.items i),(SELECT jsonb_agg(to_jsonb(a) ORDER BY a.entry_id) FROM owl_fixture_archive.entries a))")
 def deny(s):
  assert rows(s,'rooms')==rows(s,'members')==rows(s)=='0'
  snapshot=state()
  client(f"INSERT INTO owl_fixture_data.items(id,room_id,marker) VALUES({NEW_ITEM},{PAIR},'fixture-insert');",s,expect='row-level security')
  assert client(f"UPDATE owl_fixture_data.items SET marker='fixture-update' WHERE id={ITEM} RETURNING id;",s)==''
  assert client(f"DELETE FROM owl_fixture_data.items WHERE id={ITEM} RETURNING id;",s)==''
  assert expr('owl_fixture_data.create_room()',s)=='' and expr("owl_fixture_data.join_room('FIXTURE-PAIR')",s)=='' and expr("owl_fixture_data.join_room('FIXTURE-OTHER')",s)==''
  assert expr(f'owl_fixture_data.trash_available({PAIR})',s)=='f'
  assert client(f'SELECT * FROM owl_fixture_data.list_trash({PAIR});',s)==''
  assert expr(f'owl_fixture_data.move_to_trash({PAIR},{ITEM},{NEW_ENTRY})',s)=='unavailable'
  assert expr(f'owl_fixture_data.restore_from_trash({PAIR},{ENTRY})',s)=='unavailable'
  assert state()==snapshot
 run('initdb','-D',data,*(['-L',share] if share else []),'--username=postgres','--locale=C','--encoding=UTF8',
     *(['--auth-local=reject','--auth-host=scram-sha-256','--pwfile',pw] if loopback else ['--auth-local=trust','--auth-host=reject']),'--no-instructions')
 assert "'" not in str(sock)
 with (data/'postgresql.conf').open('a') as f:
  f.write(("\nlisten_addresses='127.0.0.1'\nport=%s\nunix_socket_directories=''\n"%port) if loopback else ("\nlisten_addresses=''\nunix_socket_directories='%s'\nunix_socket_permissions=0700\n"%sock))
 started=False
 try:
  run('pg_ctl','-D',data,'-l',d/'log','-t','10','-w','start');started=True
  sql(f'CREATE ROLE {OWNER} NOLOGIN; CREATE ROLE {SERVICE} NOLOGIN; CREATE ROLE {ANON} NOLOGIN; CREATE ROLE {AUTH} NOLOGIN; CREATE DATABASE {LAB} OWNER {OWNER};','postgres')
  if loopback:assert sql('SHOW listen_addresses;')=='127.0.0.1' and sql('SHOW unix_socket_directories;')==''
  else:assert sql('SHOW listen_addresses;')=='' and sql('SHOW unix_socket_directories;')==str(sock)
  for file in ('gate-lab.sql','path-lab.sql'):
   body=(here/file).read_text()
   sql(f'SET ROLE {OWNER};'+body,expect='disposable local fixture harness')
   own(body)
  assert own("SELECT count(*) FROM pg_policies WHERE schemaname='owl_fixture_data' AND permissive='RESTRICTIVE';")=='3'
  for q in ["SELECT * FROM owl_fixture.binding;",f"SELECT owl_fixture.reserve({A},-900001,1);",f"SELECT owl_fixture_access.archive_state({PAIR},{ENTRY});","SELECT * FROM owl_fixture_archive.entries;",
            f"INSERT INTO owl_fixture_data.members VALUES({PAIR},{C});", "TRUNCATE owl_fixture_data.items;"]:
   client(q,A,expect='permission denied')
  for q in ['SELECT * FROM owl_fixture_data.items;','SELECT owl_fixture_data.create_room();']:
   client(q,A,role=ANON,expect='permission denied')
  sql(f'SET ROLE {SERVICE}; SELECT * FROM owl_fixture_data.rooms;',expect='permission denied')
  deny(A);deny(A2);deny(B);deny(D);deny("'bad-uid'")
  checks.append('ordinary and anonymous private ACLs; REST RLS and create/join/three archive entrypoints deny before admission; no side effects')
  assert reserve(D)=='' and reserve(A,ch=-900002)==''
  t=reserve();assert finish(t,s=A2)=='f' and finish(t)=='t' and finish(t)=='f'
  assert admitted(A)==admitted(A2)=='t' and admitted(B)==admitted(C)==admitted(D)=='f'
  assert own("SELECT lease_until-lease_from=interval '300s' FROM owl_fixture.subject WHERE actor=11;")=='t'
  t=reserve();old=own('SELECT lease_until FROM owl_fixture.subject WHERE actor=11;')
  assert finish(t,'unavailable')=='f' and own('SELECT lease_until FROM owl_fixture.subject WHERE actor=11;')==old
  assert rows(A)==rows(A2)=='1';deny(B)
  assert finish(reserve(C),s=C)=='t' and rows(C)=='1'
  assert client(f'SELECT count(*) FROM owl_fixture_data.items WHERE room_id={PAIR};',C)=='0'
  assert client(f"UPDATE owl_fixture_data.items SET marker='fixture-update' WHERE id={ITEM} RETURNING id;",C)==''
  client(f"INSERT INTO owl_fixture_data.items(id,room_id,marker) VALUES({NEW_ITEM},{PAIR},'fixture-insert');",C,expect='row-level security')
  assert expr(f'owl_fixture_data.trash_available({PAIR})',C)=='f' and expr("owl_fixture_data.join_room('FIXTURE-PAIR')",C)==''
  assert client(f'SELECT * FROM owl_fixture_data.list_trash({PAIR});',C)=='' and expr(f'owl_fixture_data.restore_from_trash({PAIR},{ENTRY})',C)=='unavailable'
  assert rows(D)=='0'
  checks.append('positive lease shared by A/A2 only, 300s cap, transient unchanged deadline, subscribed outsider still denied pair')
  assert finish(reserve(B),s=B)=='t' and rows(B)=='1'
  # Allowed REST paths and lossless explicit archive.
  client(f"INSERT INTO owl_fixture_data.items(id,room_id,marker) VALUES({NEW_ITEM},{PAIR},'fixture-insert');")
  assert rows(A2)==rows(B)=='2'
  assert client(f"UPDATE owl_fixture_data.items SET marker='fixture-update' WHERE id={NEW_ITEM} RETURNING marker;",A2)=='fixture-update'
  client(f'UPDATE owl_fixture_data.items SET room_id={OTHER} WHERE id={NEW_ITEM};',A,expect='row-level security')
  assert expr(f'owl_fixture_data.move_to_trash({PAIR},{NEW_ITEM},{NEW_ENTRY})')=='moved'
  assert expr(f'owl_fixture_data.move_to_trash({PAIR},{NEW_ITEM},{NEW_ENTRY})',B)=='moved'
  assert rows(A2)=='1' and client(f'SELECT count(*) FROM owl_fixture_data.list_trash({PAIR});',B)=='2'
  assert expr(f'owl_fixture_data.restore_from_trash({PAIR},{NEW_ENTRY})',A2)=='restored' and expr(f'owl_fixture_data.restore_from_trash({PAIR},{NEW_ENTRY})',B)=='restored'
  assert client(f'SELECT marker FROM owl_fixture_data.items WHERE id={NEW_ITEM};',B)=='fixture-update'
  assert client(f'DELETE FROM owl_fixture_data.items WHERE id={NEW_ITEM} RETURNING marker;',B)=='fixture-update'
  newroom=expr('owl_fixture_data.create_room()',A)
  code=client(f"SELECT invite_code FROM owl_fixture_data.rooms WHERE id='{newroom}';",A)
  assert newroom and code and expr("owl_fixture_data.join_room('%s')"%code,A2)==newroom
  assert expr("owl_fixture_data.join_room('%s')"%code,B)==newroom and expr("owl_fixture_data.join_room('%s')"%code,C)==''
  checks.append('authorized REST CRUD with check, create/join capacity by account, move/list/restore retain marker and receipt')
  t=reserve();assert finish(t,'not_member')=='f';deny(A);deny(A2);assert admitted(B)=='t'
  assert finish(reserve(),'unavailable')=='f' and admitted(A)=='f'
  assert finish(reserve(),until="clock_timestamp()+interval '200ms'")=='t'
  sql('SELECT pg_sleep(0.25);');deny(A);deny(A2)
  assert finish(reserve())=='t'
  # A bound session's pending callback cannot cross even a temporary identity binding deactivation.
  t=reserve()
  own(f"UPDATE owl_fixture.binding SET active=false WHERE session_id={A};")
  assert admitted(A)=='f' and admitted(A2)=='t' and finish(t)=='f'
  own(f"UPDATE owl_fixture.binding SET active=true WHERE session_id={A};")
  assert finish(t)=='f' and admitted(A)=='t'
  sql(G+f"UPDATE owl_fixture.binding SET actor=33 WHERE session_id={A};",expect='cannot be reassigned')
  # Revoke atomically consumes old pending reservation from any verified session.
  for _ in range(3):
   assert revoke(A2)=='t' and finish(reserve())=='t'
   t=reserve()
   gate=Barrier(2)
   def compete(f):gate.wait(timeout=5);return f()
   with ThreadPoolExecutor(max_workers=2) as pool:list(pool.map(compete,[lambda:finish(t),lambda:revoke(A2)]))
   assert admitted(A)==admitted(A2)=='f' and finish(t)=='f'
  checks.append('negative/revoke and actual TTL expiry stop A/A2 together; stale response and changed binding/version denied')
  # Repopulate a lease; an in-flight authorized operation takes its shared lease lock,
  # revocation waits for that already-authorized transaction, later operations deny.
  assert finish(reserve())=='t'
  ready=Event();revoked=Event()
  proc_env=env.copy();proc=subprocess.Popen([str(bin/'psql'),'-X','-qAt','--set=ON_ERROR_STOP=1','-h',host,'-p',port,'-U','postgres','-d',LAB],stdin=subprocess.PIPE,stdout=subprocess.PIPE,stderr=subprocess.PIPE,text=True,env=proc_env,cwd=name)
  try:
   proc.stdin.write(f"SET ROLE {AUTH};SET owl.fixture_verified_uid={A};BEGIN;SELECT owl_fixture_access.has_admission();\n");proc.stdin.flush()
   assert proc.stdout.readline().strip()=='t'
   def pending_revoke():
    ready.set();result=revoke(A2);revoked.set();return result
   with ThreadPoolExecutor(max_workers=1) as pool:
    f=pool.submit(pending_revoke);assert ready.wait(2)
    assert not revoked.wait(0.12),'unexpected completion while lease row still locked'
    proc.stdin.write('COMMIT;\n');proc.stdin.flush();assert f.result(5)=='t'
   assert admitted(A)==admitted(A2)=='f'
  finally:
   proc.stdin.close();proc.wait(timeout=5)
  # Expiry during an archive advisory lock wait must be rechecked before a definer side effect.
  blocker=subprocess.Popen([str(bin/'psql'),'-X','-qAt','--set=ON_ERROR_STOP=1','-h',host,'-p',port,'-U','postgres','-d',LAB],stdin=subprocess.PIPE,stdout=subprocess.PIPE,stderr=subprocess.PIPE,text=True,env=env,cwd=name)
  try:
   blocker.stdin.write(f"BEGIN;SELECT pg_advisory_xact_lock(hashtextextended('fixture-trash/'||{PAIR}::text||'/'||{NEW_ENTRY}::text,0));SELECT 'locked';\n");blocker.stdin.flush()
   assert blocker.stdout.readline().strip()==''
   assert blocker.stdout.readline().strip()=='locked'
   assert finish(reserve(),until="clock_timestamp()+interval '500ms'")=='t'
   before=state()
   with ThreadPoolExecutor(max_workers=1) as pool:
    f=pool.submit(lambda: expr(f'owl_fixture_data.move_to_trash({PAIR},{ITEM},{NEW_ENTRY})'))
    sql("SELECT pg_sleep(0.65);")
    blocker.stdin.write('COMMIT;\n');blocker.stdin.flush()
    assert f.result(5)=='unavailable'
   assert state()==before
  finally:
   blocker.stdin.close();blocker.wait(timeout=5)
  checks.append('native separate-session in-flight request serialized before revoke, expiry during archive lock wait denies without side effects')
  assert finish(reserve())=='t';t=reserve();before=state()
  own("UPDATE owl_fixture.policy SET channel=-900002,generation=2;")
  assert admitted(A)==admitted(B)==admitted(C)=='f' and finish(t)=='f' and finish(t,g=2,ch=-900002)=='f'
  assert reserve(A)=='' and finish(reserve(g=2,ch=-900002),g=2,ch=-900002)=='t' and admitted(A2)=='t'
  assert state()==before
  checks.append('generation/channel rotation denies every old lease and ticket; fresh verification restores same data')
  print(json.dumps({'engine':run('postgres','--version'),'checks':checks,'transport':'SCRAM IPv4 loopback only' if loopback else 'private Unix socket only','database':'disposable synthetic','actual_supabase_access':False,'external_requests':0},indent=2))
 finally:
  if started:run('pg_ctl','-D',data,'-w','-m','fast','stop')
