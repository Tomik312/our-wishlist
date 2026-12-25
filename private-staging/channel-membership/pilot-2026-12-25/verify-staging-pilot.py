"""Local disposable PostgreSQL only. No DB URL, no real Telegram IDs."""
import os,subprocess,tempfile,pathlib,secrets,socket,json,concurrent.futures,sys
if len(sys.argv)!=3: raise SystemExit('usage: verify-staging-pilot.py PG_BIN PG_SHARE')
bin=pathlib.Path(sys.argv[1]).resolve(); share=pathlib.Path(sys.argv[2]).resolve()
source=pathlib.Path(__file__).with_name('staging-pilot.sql').read_text()
a=source.index('DO $guard$');b=source.index('CREATE SCHEMA',a)
# The deployed fingerprint guard must refuse the disposable server. Adapt only
# that precondition for this isolated lab; run all exact DDL, RLS, grants and routines.
local=source[:a]+"""DO $guard$ BEGIN IF current_database()<>'owl_stage_test_local' OR current_user<>'postgres' THEN RAISE EXCEPTION 'local guard'; END IF; END $guard$;\n"""+source[b:]
with tempfile.TemporaryDirectory(prefix='owl-pilot-stage-test-') as name:
 d=pathlib.Path(name); pw=d/'pw'; password=secrets.token_urlsafe(32);pw.write_text(password+'\n');pw.chmod(0o600)
 with socket.socket() as s:s.bind(('127.0.0.1',0));port=s.getsockname()[1]
 env={'HOME':name,'PATH':str(bin)+':/usr/bin:/bin','LC_ALL':'C','TZ':'UTC','PGCONNECT_TIMEOUT':'5','PGPASSWORD':password}
 if os.environ.get('LD_LIBRARY_PATH'):env['LD_LIBRARY_PATH']=os.environ['LD_LIBRARY_PATH']
 def run(tool,*args,body=None,expect=None):
  r=subprocess.run([str(bin/tool),*map(str,args)],input=body,text=True,env=env,capture_output=True,timeout=60)
  if expect:assert r.returncode and expect in r.stderr,(r.returncode,r.stderr)
  else:assert not r.returncode,(r.returncode,r.stderr)
  return r.stdout.strip()
 data=d/'data';run('initdb','-D',data,'-L',share,'--username=postgres','--locale=C','--encoding=UTF8','--auth-local=reject','--auth-host=scram-sha-256','--pwfile',pw,'--no-instructions')
 with (data/'postgresql.conf').open('a') as f:f.write(f"\nlisten_addresses='127.0.0.1'\nport={port}\nunix_socket_directories=''\n")
 def sql(q,db='owl_stage_test_local',expect=None):
  return run('psql','-X','-qAt','--set=ON_ERROR_STOP=1','-h','127.0.0.1','-p',port,'-U','postgres','-d',db,body=q,expect=expect)
 def svc(expr):return sql('SET ROLE service_role;SELECT '+expr+';')
 started=False
 try:
  run('pg_ctl','-D',data,'-l',d/'log','-t','10','-w','start');started=True
  sql('CREATE ROLE anon NOLOGIN; CREATE ROLE authenticated NOLOGIN; CREATE ROLE authenticator NOLOGIN; CREATE ROLE service_role NOLOGIN BYPASSRLS; CREATE DATABASE owl_stage_test_local;','postgres')
  sql(source,expect='Isolated Staging fingerprint mismatch')
  # Reproduce Supabase-like default execute and table ACL before running exact DDL.
  sql('ALTER DEFAULT PRIVILEGES GRANT ALL ON TABLES TO anon,authenticated,authenticator,service_role; ALTER DEFAULT PRIVILEGES GRANT EXECUTE ON FUNCTIONS TO anon,authenticated,authenticator,service_role;')
  sql(local)
  assert sql("SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='owl_stage_member_private' AND c.relkind='r' AND c.relrowsecurity;")=='2'
  for role in ['anon','authenticated','authenticator']:
   sql(f"SET ROLE {role};SELECT public.owl_stage_member_cleanup();",expect='permission denied')
   sql(f"SET ROLE {role};SELECT * FROM owl_stage_member_private.slots;",expect='permission denied')
  sql('SET ROLE service_role;SELECT * FROM owl_stage_member_private.slots;',expect='permission denied')
  assert sql("SELECT count(*) FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND p.proname LIKE 'owl_stage_member_%' AND has_function_privilege('service_role',p.oid,'EXECUTE') AND NOT has_function_privilege('anon',p.oid,'EXECUTE') AND NOT has_function_privilege('authenticated',p.oid,'EXECUTE');")=='4'
  begin=lambda slot:svc(f"public.owl_stage_member_begin('{slot}',-900001,1,repeat('a',64),repeat('b',64))")
  consume=lambda slot,t:svc(f"public.owl_stage_member_consume('{slot}',-900001,1,'{t}',repeat('a',64))")
  claim=lambda slot,t,tag:svc(f"public.owl_stage_member_claim('{slot}',-900001,1,'{t}',repeat('{tag}',64))")
  with concurrent.futures.ThreadPoolExecutor(max_workers=6) as pool:out=list(pool.map(lambda _:begin('subscribed'),range(6)))
  assert sum(bool(x) for x in out)==1
  t=next(x for x in out if x)
  with concurrent.futures.ThreadPoolExecutor(max_workers=6) as pool:out=list(pool.map(lambda _:consume('subscribed',t),range(6)))
  assert sum(bool(x) for x in out)==1
  proof=json.loads(next(x for x in out if x));assert proof['nonceHash']=='b'*64 and proof['channel']=='-900001' and proof['expiresAt']-proof['issuedAt']==180
  assert claim('subscribed',t,'c')=='t' and claim('subscribed',t,'c')=='f'
  t=begin('unsubscribed');assert consume('unsubscribed',t) and claim('unsubscribed',t,'c')=='f'
  t=begin('unsubscribed');assert consume('unsubscribed',t) and claim('unsubscribed',t,'d')=='t'
  assert not svc("public.owl_stage_member_begin('subscribed',-900002,1,repeat('a',64),repeat('b',64))")
  for i in range(7):
   t=begin('subscribed');assert t and consume('subscribed',t) and claim('subscribed',t,'c')=='t'
  assert not begin('subscribed')
  assert svc('public.owl_stage_member_cleanup()')=='0'
  sql("UPDATE owl_stage_member_private.pilot SET expires=clock_timestamp()-interval '1 second';")
  assert svc('public.owl_stage_member_cleanup()')=='2'
  assert sql("SELECT count(*)=0 FROM owl_stage_member_private.slots WHERE tag IS NOT NULL OR ticket IS NOT NULL OR binder_digest IS NOT NULL OR nonce_digest IS NOT NULL;")=='t'
  assert not begin('unsubscribed')
  print('Native PostgreSQL 17: staging fingerprint denies local; exact adapted DDL, RLS, 4 RPC ACLs, concurrency, 2 distinct slots, cap 8, channel pin, expiry cleanup PASS; no external calls.')
 finally:
  if started:run('pg_ctl','-D',data,'-m','immediate','-w','stop')
