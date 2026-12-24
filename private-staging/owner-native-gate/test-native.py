#!/usr/bin/env python3
"""Disposable PostgreSQL fixture only. Never accepts a database URL/credentials/host."""
import hashlib,json,os,pathlib as P,socket,subprocess as sp,sys,tempfile,time,uuid
here=P.Path(__file__).resolve().parent
if len(sys.argv)!=2: raise SystemExit('usage: test-native.py /path/to/verified-proof.sql')
proof=P.Path(sys.argv[1]).read_bytes()
assert hashlib.sha256(proof).hexdigest()=='52ea3c8a299b88794044c9745bb832c46deeee641bf2d7860f46842be2f10d1c','proof source mismatch'
pgroot=P.Path(os.getenv('OWL_LOCAL_PGROOT','/tmp/owl-proof-pgnew/deb/root'))
bin=pgroot/'usr/lib/postgresql/17/bin'; share=pgroot/'usr/share/postgresql/17'
env={k:v for k,v in os.environ.items() if not k.startswith('PG')}; env['LD_LIBRARY_PATH']=str(pgroot/'usr/lib/x86_64-linux-gnu')
def cmd(args,*,env=env,input=None): return sp.run(args,input=input,text=True,capture_output=True,env=env)
def must(x):
 if x.returncode:raise RuntimeError(x.stderr.strip())
 return x.stdout.strip()
def q(x):return "null" if x is None else "'"+str(x).replace("'","''")+"'"
def dig(x):return hashlib.sha256(x.encode()).hexdigest()
rng=lambda:str(uuid.uuid4()); count=0
def check(value,name):
 global count
 if not value: raise AssertionError(name)
 count+=1; print('ok',count,name,flush=True)
# All values created in memory for this cluster only; never output identities or credentials.
uid,iid,session,actor,other,other_iid,other_session,same_user_other_session,stale_session,provider_id=[rng() for _ in range(10)]
subject='opaque:subject-'+rng(); other_subject='opaque:other-'+rng()
provider='custom:telegram-owner'; issuer='https://oauth.telegram.org'; origin='https://ourwishlist-private-staging.vercel.app'; audience='8123456789'
fingerprint='e90dde0b555f08f38988600aefe0d1d299862a685f8c2e675731220f490d2ba1'
with tempfile.TemporaryDirectory(prefix='owl-native-gate-db-') as td:
 d=P.Path(td);pw=d/'pw';pw.write_text(rng());pw.chmod(0o600)
 with socket.socket() as ss:ss.bind(('127.0.0.1',0));port=str(ss.getsockname()[1])
 e={**env,'PGHOST':'127.0.0.1','PGPORT':port,'PGDATABASE':'postgres','PGUSER':'fixture_owner','PGPASSWORD':pw.read_text(),'PGCONNECT_TIMEOUT':'2'}
 ctl=[str(bin/'pg_ctl'),'-D',str(d/'cluster')]
 must(cmd([bin/'initdb','-U','fixture_owner','--auth=scram-sha-256','--pwfile',pw,'-L',share,'--no-locale','-E','UTF8','-D',d/'cluster']))
 boot=cmd(ctl+['-o',f"-c listen_addresses=127.0.0.1 -c unix_socket_directories='' -p {port}",'-l',str(d/'pg.log'),'-w','start'])
 if boot.returncode:raise RuntimeError('local PostgreSQL failed startup')
 def run(sql,role=None,fail=False):
  ans=cmd([bin/'psql','-X','-qAt','-v','ON_ERROR_STOP=1'],env=e,input=(('set role '+role+';') if role else '')+sql)
  if fail:return ans.returncode!=0
  return must(ans)
 def asyncq(sql,role):
  return sp.Popen([bin/'psql','-X','-qAt','-v','ON_ERROR_STOP=1','-c','set role '+role+'; '+sql],env=e,text=True,stdout=sp.PIPE,stderr=sp.PIPE)
 def finish(p):
  out,err=p.communicate(timeout=10)
  if p.returncode:raise RuntimeError(err)
  return out.strip()
 def now():return int(run('select floor(extract(epoch from clock_timestamp()))::bigint;'))
 def invoke(name,*args):return 'select '+name+'('+','.join(map(q,args))+')'
 def proof_op(name,*args):return run(invoke('owl_owner_enrollment_proof.'+name,*args),'postgres')
 def proof_rpc(name,*args):return run(invoke('public.owner_enrollment_proof_'+name,*args),'service_role')
 def op(name,*args):return run(invoke('owl_owner_native_gate.operator_'+name,*args),'postgres')
 def rpc(name,args=None):return run(invoke('public.owner_native_gate_'+name,*(args if args is not None else pins())),'service_role')
 def pins():
  n=now();return [uid,iid,session,actor,dig(subject),audience,n,n+600]
 def select_exact():return proof_op('operator_select',uid,iid,audience)
 def prepare():return op('prepare',uid,iid,session,actor)
 def new_proof(confirm=True):
  n=now();a=[dig(rng()),dig(rng()),uid,iid,dig(rng()),n,n+180,origin,issuer,audience]
  assert proof_rpc('create',*a)=='t'
  assert json.loads(proof_rpc('consume',*a[:4]))['subjectDigest']==dig(subject)
  n=now(); phrase=dig(rng()); assert proof_rpc('finish',*a[:4],dig(subject),phrase,n,min(n+120,a[6]))=='t'
  if confirm: assert proof_op('operator_confirm',a[0],uid,iid,phrase)=='t'
  return a[0],phrase
 def activate(attempt):return op('activate',uid,iid,session,actor,attempt)
 try:
  run("""create role postgres login nosuperuser bypassrls; create role anon; create role authenticated; create role service_role bypassrls; create role authenticator; create role managed_auth_owner;
  grant create on database postgres to postgres; grant create on schema public to postgres; create schema auth authorization managed_auth_owner;
  set role managed_auth_owner; create table auth.users(id uuid primary key,is_anonymous boolean not null default false,deleted_at timestamptz,banned_until timestamptz);
  create table auth.identities(id uuid primary key,user_id uuid not null references auth.users(id),provider text not null,provider_id text not null,unique(provider,provider_id));
  create table auth.sessions(id uuid primary key,user_id uuid not null references auth.users(id),created_at timestamptz not null default clock_timestamp(),not_after timestamptz);
  create table auth.custom_oauth_providers(id uuid primary key,identifier text not null,issuer text,enabled boolean,client_id text);
  alter table auth.users enable row level security;alter table auth.identities enable row level security;alter table auth.sessions enable row level security;alter table auth.custom_oauth_providers enable row level security;
  grant usage on schema auth to postgres;grant select,update on auth.users,auth.identities,auth.sessions to postgres;grant select on auth.custom_oauth_providers to postgres;
  reset role;alter default privileges for role postgres in schema public grant execute on functions to anon,authenticated,service_role,authenticator;""")
  run(f"insert into auth.users(id) values('{uid}'),('{other}');insert into auth.identities values('{iid}','{uid}','{provider}','{subject}'),('{other_iid}','{other}','{provider}','{other_subject}');insert into auth.custom_oauth_providers values('{provider_id}','{provider}','{issuer}',true,'{audience}');insert into auth.sessions(id,user_id) values('{session}','{uid}'),('{same_user_other_session}','{uid}'),('{other_session}','{other}');insert into auth.sessions(id,user_id,created_at) values('{stale_session}','{uid}',clock_timestamp()-interval '11 minutes');")
  exact=proof.decode();run('begin;'+exact.replace(fingerprint,dig(provider_id))+';commit;','postgres')
  gate=(here/'gate.sql').read_text(); fixture=gate.replace(fingerprint,dig(provider_id))
  check(run(invoke('public.owner_native_gate_probe',*pins()),'service_role',True),'red: no gate interface before candidate SQL')
  check(run(gate,'postgres',True),'wrong project-specific fingerprint denies migration')
  run('revoke update on auth.sessions from postgres;')
  check(run(fixture,'postgres',True),'missing native lock capability denies migration; does not grant itself')
  run('grant update on auth.sessions to postgres;')
  run('grant usage on schema owl_owner_enrollment_proof to service_role;','postgres')
  check(run(fixture,'postgres',True),'weakened proof ACL denies migration')
  run('revoke usage on schema owl_owner_enrollment_proof from service_role;','postgres')
  run(fixture,'postgres')
  check(run('select count(*)=0 from owl_owner_native_gate.binding','postgres')=='t','empty deny-all initial state')
  check(rpc('observe')=='f' and rpc('probe')=='f' and prepare()=='f','unselected and unprepared denies')
  check(select_exact()=='t','operator selects fresh native identity')
  old,_=new_proof();check(prepare()=='f' and activate(old)=='f' and rpc('probe')=='f','old proof confirmation cannot enroll or grant access')
  check(select_exact()=='t','new generation explicitly selected')
  for bad in [(uid,iid,other_session,actor),(uid,iid,stale_session,actor),(uid,iid,rng(),actor),(uid,iid,session,uid),(uid,iid,session,iid),(uid,iid,session,session),(other,other_iid,other_session,actor)]:
   check(op('prepare',*bad)=='f','prepare denies wrong/stale session, account or derived actor')
  check(prepare()=='t' and prepare()=='f','operator explicitly pins one fresh exact session once')
  for index, value in [(0,other),(1,other_iid),(2,same_user_other_session),(3,rng()),(4,dig(other_subject)),(5,'8123'),(6,1),(7,1),(7,now()+4000)]:
   p=pins();p[index]=value;check(rpc('observe',p)=='f',f'observation rejects argument {index}')
  check(rpc('probe')=='f' and activate(old)=='f','prepared intent never becomes access')
  p=pins();cs=[asyncq(invoke('public.owner_native_gate_observe',*p),'service_role') for _ in range(2)]
  check(sum(finish(c)=='t' for c in cs)==1,'concurrent observations accepted once only')
  check(rpc('probe')=='f' and activate(old)=='f','observed session is not authority')
  attempt,phrase=new_proof(False);check(activate(attempt)=='f','verified but unconfirmed Telegram proof denied')
  check(proof_op('operator_confirm',attempt,uid,iid,phrase)=='t' and rpc('probe')=='f','operator confirmation alone still no gate access')
  for bad in [(uid,iid,same_user_other_session,actor,attempt),(uid,iid,session,rng(),attempt),(uid,other_iid,session,actor,attempt),(uid,iid,session,actor,old)]:
   check(op('activate',*bad)=='f','activation rejects wrong proof/session/actor')
  cs=[asyncq(invoke('owl_owner_native_gate.operator_activate',uid,iid,session,actor,attempt),'postgres') for _ in range(2)]
  check(sum(finish(c)=='t' for c in cs)==1,'explicit activation once under concurrency')
  check(rpc('probe')=='t' and rpc('observe')=='f' and not prepare()=='t','active exactly once, diagnostic only')
  for index,value in [(0,other),(1,other_iid),(2,same_user_other_session),(3,rng()),(4,dig(other_subject)),(5,'8123'),(6,now()-601),(7,now()-1),(7,now()+4000)]:
   p=pins();p[index]=value;check(rpc('probe',p)=='f',f'probe rejects wrong identity/session/actor/expired claims {index}')
  for role in ['anon','authenticated','authenticator','service_role']:
   check(run('select * from owl_owner_native_gate.binding',role,True),role+' denied private gate table')
   for name,args in [('prepare',[uid,iid,session,actor]),('activate',[uid,iid,session,actor,attempt]),('revoke',[])]:
    check(run(invoke('owl_owner_native_gate.operator_'+name,*args),role,True),role+' denied operator '+name)
   if role!='service_role':
    for name in ['observe','probe']:check(run(invoke('public.owner_native_gate_'+name,*pins()),role,True),role+' denied public '+name)
  check(run("select count(*)=2 from pg_proc where proname like 'owner_native_gate_%' and has_function_privilege('service_role',oid,'execute')")=='t','only two diagnostic service RPCs')
  # Native status/identity/provider/session changes immediately close subsequent calls; no metadata fallback.
  for col,bad,good in [('is_anonymous','true','false'),('deleted_at','now()','null'),('banned_until',"now()+interval '1 hour'",'null')]:
   run(f"update auth.users set {col}={bad} where id='{uid}'");check(rpc('probe')=='f','native account status closes '+col);run(f"update auth.users set {col}={good} where id='{uid}'")
  run(f"insert into auth.identities values('{rng()}','{uid}','other-provider','synthetic')");check(rpc('probe')=='f','additional identity closes gate');run("delete from auth.identities where provider='other-provider'")
  run(f"update auth.identities set provider_id='mutated' where id='{iid}'");check(rpc('probe')=='f','opaque subject mutation denied');run(f"update auth.identities set provider_id='{subject}' where id='{iid}'")
  for col,bad,good in [('enabled','false','true'),('enabled','null','true'),('client_id',"'8123'",q(audience)),('issuer',"'https://invalid.example'",q(issuer))]:
   run(f"update auth.custom_oauth_providers set {col}={bad}");check(rpc('probe')=='f','provider drift denied '+col);run(f"update auth.custom_oauth_providers set {col}={good}")
  run(f"update auth.sessions set not_after=now()-interval '1 sec' where id='{session}'");check(rpc('probe')=='f','session not_after denied');run(f"update auth.sessions set not_after=null where id='{session}'")
  run(f"update auth.sessions set user_id='{other}' where id='{session}'");check(rpc('probe')=='f','session relinking denied');run(f"update auth.sessions set user_id='{uid}' where id='{session}'")
  born=run(f"select created_at from auth.sessions where id='{session}'")
  run(f"update auth.sessions set created_at=created_at-interval '1 sec' where id='{session}'");check(rpc('probe')=='f','session creation mutation denied');run(f"update auth.sessions set created_at={q(born)} where id='{session}'")
  check(run('begin isolation level repeatable read;'+invoke('public.owner_native_gate_probe',*pins())+';rollback;','service_role')=='f','unapproved isolation denied')
  check(rpc('probe')=='t','exact restored synthetic binding usable before revoke')
  check(op('revoke')=='t' and rpc('probe')=='f' and activate(attempt)=='f' and op('revoke')=='f','revoke blocks immediately, no replay')
  check(prepare()=='f','cannot reprepare same generation')
  check(select_exact()=='t' and prepare()=='t' and rpc('observe')=='t','fresh preparation after revoke')
  a,_=new_proof();check(activate(a)=='t' and rpc('probe')=='t','active lease attached to selected generation')
  check(select_exact()=='t' and rpc('probe')=='f','reselecting even same native identity closes prior activation')
  check(op('revoke')=='t' and prepare()=='t','new generation requires separate prepare after revoke')
  p=pins();n=now();a=[dig(rng()),dig(rng()),uid,iid,dig(rng()),n,n+180,origin,issuer,audience]
  check(proof_rpc('create',*a)=='t' and rpc('observe',p)=='f','proof created before observation denies observation')
  check(op('revoke')=='t' and select_exact()=='t' and prepare()=='t' and rpc('observe')=='t','clean fresh generation for expiry test')
  a,_=new_proof();run(f"update owl_owner_enrollment_proof.attempt set issued_at=issued_at-200,challenge_expires_at=challenge_expires_at-200,consumed_at=consumed_at-200,verified_at=verified_at-200,result_expires_at=result_expires_at-200,confirmed_at=confirmed_at-200 where attempt_hash='{a}'")
  check(activate(a)=='f','expired confirmed proof denied')
  check(op('revoke')=='t' and select_exact()=='t' and prepare()=='t' and rpc('observe')=='t','clean fresh generation for gate expiry test')
  a,_=new_proof();check(activate(a)=='t' and rpc('probe')=='t','fresh explicit gate active for expiry fixture')
  run("update owl_owner_native_gate.binding set prepared_at=prepared_at-601,pending_until=pending_until-601,observed_at=observed_at-601,activated_at=activated_at-601,active_until=active_until-601")
  check(rpc('probe')=='f' and activate(a)=='f','expired active authorization denied without new proof')
  check(op('revoke')=='t' and select_exact()=='t' and prepare()=='t' and rpc('observe')=='t','clean fresh generation for sign-out test')
  a,_=new_proof();check(activate(a)=='t' and rpc('probe')=='t','fresh explicit gate active for sign-out fixture')
  name='owl_native_gate_session_hold'
  holder=asyncq("begin;set local application_name="+q(name)+";"+invoke('public.owner_native_gate_probe',*pins())+"; select pg_sleep(.65);commit;",'service_role')
  for _ in range(100):
   if run("select exists(select from pg_stat_activity where application_name="+q(name)+" and wait_event='PgSleep')")=='t':break
   time.sleep(.015)
  else:raise AssertionError('local probe transaction did not acquire locks')
  deletion=asyncq(f"delete from auth.sessions where id='{session}'",'fixture_owner');time.sleep(.09)
  check(deletion.poll() is None,'native sign-out waits for in-flight gate session lock')
  finish(holder);finish(deletion)
  check(rpc('probe')=='f','deleted session (sign-out) denied even with unexpired claims')
  check(run('select count(*)=2 from auth.users')=='t' and run('select count(*)=2 from auth.identities')=='t','feature did not create or alter native users or identities')
  check(run("select count(*)=0 from pg_proc where proname='owner_panel_stage_call'")=='t','no draft, owner panel or delivery RPC created')
  print(f'{count}/{count} checks passed, synthetic native PostgreSQL only. No hosted DDL or real authority.')
 finally:cmd(ctl+['-m','immediate','-w','stop'])
