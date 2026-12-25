#!/usr/bin/env python3
"""Native local reproduction; intentionally accepts no endpoint, real IDs, DSN or credentials."""
from pathlib import Path
from tempfile import TemporaryDirectory
import json, os, secrets, socket, subprocess, sys
loopback='--loopback-scram' in sys.argv
if loopback:sys.argv.remove('--loopback-scram')
if len(sys.argv) not in (2,3) or not __debug__:sys.exit('usage: verify-native.py PG_BIN [PG_SHARE] [--loopback-scram]')
bin=Path(sys.argv[1]).resolve(); share=Path(sys.argv[2]).resolve() if len(sys.argv)==3 else None
here=Path(__file__).resolve().parent
LAB='owl_exact_stage_local_lab'
def uid(n):return "'00000000-0000-4000-8000-%012d'"%n
A,A2,B,C,D=map(uid,[1,2,3,4,5]); ROOM,OTHER,EMPTY=map(uid,[100001,100002,100003]); ITEM,OTHER_ITEM,NEW_ITEM,ENTRY,COMMENT=map(uid,[200001,200002,200003,300001,400001])
checks=[]
with TemporaryDirectory(prefix='owl-stage-app-') as name:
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
 def sql(q,db=LAB,expect=None):return run('psql','-X','-qAt','--set=ON_ERROR_STOP=1','-h',host,'-p',port,'-U','postgres','-d',db,body=q,expect=expect)
 def client(q,s=A,role='authenticated',expect=None):return sql(f'SET ROLE {role}; SET request.jwt.claim.sub={s};'+q,expect=expect)
 def expr(x,s=A):return client('SELECT '+x+';',s)
 def count(s,t):return client('SELECT count(*) FROM public.'+t+';',s)
 def snapshot(s,r=ROOM):return json.loads(client(f'BEGIN READ ONLY;SELECT public.owl_app_gate_snapshot({r});COMMIT;',s))
 def state():return sql("SELECT jsonb_build_array((SELECT count(*) FROM public.wishlist_rooms),(SELECT count(*) FROM public.wishlist_members),(SELECT jsonb_agg(to_jsonb(w) order by w.id) FROM public.wishlist_items w),(SELECT jsonb_agg(to_jsonb(e) order by e.entry_id) FROM owl_trash_private.entries e),(SELECT jsonb_agg(to_jsonb(t) order by t.id) FROM owl_discussion_private.threads t),(SELECT jsonb_agg(to_jsonb(c) order by c.id) FROM owl_discussion_private.comments c),(SELECT jsonb_agg(to_jsonb(r) order by r.author_account) FROM owl_discussion_private.reactions r));")
 def deny(s):
  before=state()
  assert [count(s,t) for t in ('wishlist_rooms','wishlist_members','wishlist_items')]==['0','0','0']
  assert snapshot(s)=={'status':'denied'} and snapshot(s,EMPTY)=={'status':'denied'}
  client(f"INSERT INTO public.wishlist_items(id,room_id,text) VALUES({NEW_ITEM},{ROOM},'fixture');",s,expect='row-level security')
  assert client(f"UPDATE public.wishlist_items SET text='changed' WHERE id={ITEM} RETURNING id;",s)==''
  assert client(f"DELETE FROM public.wishlist_items WHERE id={ITEM} RETURNING id;",s)==''
  client("SELECT public.create_wishlist_room();",s,expect='Subscription admission required')
  client("SELECT public.join_wishlist_room('WRONG');",s,expect='Subscription admission required')
  assert expr(f'public.wish_trash_available({ROOM})',s)=='f'
  assert client(f'SELECT * FROM public.list_wish_trash({ROOM});',s)=='' and client(f'SELECT * FROM owl_trash_private.read_page({ROOM},NULL,NULL);',s)==''
  assert expr(f"public.move_wish_to_trash({ROOM},{ITEM},{ENTRY},'{{}}')",s)=='unavailable'
  assert expr(f'public.restore_trashed_wish({ROOM},{ENTRY})',s)=='unavailable'
  assert expr(f'owl_trash_private.lock_entry({ROOM},{ENTRY})',s)==''
  assert expr(f'public.open_wish_discussion({ROOM},{ITEM})',s)=='' and expr(f'public.wish_discussion_page({ROOM},{ITEM})',s)==''
  assert expr(f'owl_discussion_private.page({ROOM},{ITEM},NULL,NULL)',s)==''
  assert expr(f"owl_discussion_private.mutate({ROOM},{ITEM},NULL,'open',NULL,NULL,NULL)",s)=='unavailable'
  assert expr(f"public.save_wish_comment({ROOM},{ITEM},NULL,{COMMENT},'fixture',0)",s)=='unavailable'
  assert expr(f'public.remove_wish_comment({ROOM},{ITEM},NULL,{COMMENT},1)',s)=='unavailable'
  assert expr(f"public.set_wish_reaction({ROOM},{ITEM},NULL,'heart')",s)=='unavailable'
  assert state()==before
 run('initdb','-D',data,*(['-L',share] if share else []),'--username=postgres','--locale=C','--encoding=UTF8',
     *(['--auth-local=reject','--auth-host=scram-sha-256','--pwfile',pw] if loopback else ['--auth-local=trust','--auth-host=reject']),'--no-instructions')
 assert "'" not in str(sock)
 with (data/'postgresql.conf').open('a') as f:
  f.write(("\nlisten_addresses='127.0.0.1'\nport=%s\nunix_socket_directories=''\n"%port) if loopback else ("\nlisten_addresses=''\nunix_socket_directories='%s'\nunix_socket_permissions=0700\n"%sock))
 started=False
 try:
  run('pg_ctl','-D',data,'-l',d/'log','-t','10','-w','start');started=True
  sql(f'CREATE ROLE anon NOLOGIN; CREATE ROLE authenticated NOLOGIN; CREATE ROLE service_role NOLOGIN; CREATE DATABASE {LAB};','postgres')
  assert sql('SHOW listen_addresses;')==('127.0.0.1' if loopback else '')
  fixture=(here/'local-catalog-fixture.sql').read_text()
  sql(fixture,expect='local fixture only')
  sql("SET owl.exact_stage_local='fixture-only';"+fixture)
  migration=(here/'staging-app-gates.sql').read_text()
  baseline_catalog=sql("SELECT jsonb_agg(jsonb_build_array(n.nspname,p.proname,oidvectortypes(p.proargtypes),md5(pg_get_functiondef(p.oid)),(SELECT string_agg(a::text,'|' ORDER BY a::text) FROM unnest(p.proacl)a)) ORDER BY n.nspname,p.proname,oidvectortypes(p.proargtypes)) FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname IN ('public','owl_trash_private','owl_discussion_private','owl_memory_private','owl_text_cas_private') AND p.prokind='f';")

  sql("UPDATE owl_app_gate_private.policy SET mode='required';")
  sql(migration,expect='Stage-only locked policy required')
  sql("UPDATE owl_app_gate_private.policy SET mode='locked';")
  # Fingerprint negative control: mutate unrelated trigger volatility, restore precisely.
  sql("ALTER FUNCTION owl_memory_private.record_completion() IMMUTABLE;")
  sql(migration,expect='Stage function drift')
  sql("ALTER FUNCTION owl_memory_private.record_completion() VOLATILE;")
  sql(migration)
  assert sql("SELECT count(*) FROM pg_policies WHERE schemaname='public' AND permissive='RESTRICTIVE';")=='3'
  assert sql("SELECT count(*) FROM auth.users;")=='1'
  rollback_fingerprints=json.loads(sql("SELECT jsonb_build_object('functions',(SELECT jsonb_agg(jsonb_build_object('name',n.nspname||'.'||p.proname||'('||oidvectortypes(p.proargtypes)||')','digest',md5(pg_get_functiondef(p.oid)),'acl',(SELECT string_agg(a::text,'|' ORDER BY a::text) FROM unnest(p.proacl)a),'definer',p.prosecdef)) FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname IN ('public','owl_trash_private','owl_discussion_private') AND p.prokind='f' AND pg_get_functiondef(p.oid) LIKE '%owl_app_gate_private.has_admission()%'),'policies',(SELECT jsonb_agg(jsonb_build_object('relation',schemaname||'.'||tablename,'name',policyname,'digest',md5(cmd||':'||coalesce(qual,'')||':'||coalesce(with_check,'')))) FROM pg_policies WHERE schemaname='public' AND policyname LIKE 'owl_strict_channel_%'));"))
  for r in ('anon','service_role'):
   for x in ('public.create_wishlist_room()', "public.join_wishlist_room('x')",f'public.owl_app_gate_snapshot({ROOM})'):
    client('SELECT '+x+';',role=r,expect='permission denied')
  checks.append('locked/fingerprint guards, exact hosted definition fingerprints, explicit ACLs, owner diagnostic Auth row unchanged')
  sql(f"""
 INSERT INTO auth.users VALUES ({A}),({A2}),({B}),({C}),({D});
 INSERT INTO public.wishlist_device_identities(user_id,telegram_id) VALUES({A},11),({A2},11),({B},22),({C},33);
 INSERT INTO public.wishlist_rooms(id,invite_code,created_by) VALUES({ROOM},'PAIR',{A}),({OTHER},'OTHER',{C}),({EMPTY},'EMPTY',{A});
 INSERT INTO public.wishlist_members(room_id,user_id) VALUES ({ROOM},{A}),({ROOM},{A2}),({ROOM},{B}),({OTHER},{C}),({EMPTY},{A});
 INSERT INTO public.wishlist_items(id,room_id,text) VALUES({ITEM},{ROOM},'fixture-one'),({OTHER_ITEM},{OTHER},'fixture-other');
 """)
  deny(A);deny(B);deny(D)
  sql(f"UPDATE owl_app_gate_private.policy SET mode='required'; INSERT INTO owl_app_gate_private.fixture_leases SELECT x,clock_timestamp()+interval '60s' FROM (VALUES({A}::uuid),({A2}::uuid),({C}::uuid)) t(x);")
  deny(B)
  result=snapshot(A)
  assert result['status']=='allowed' and result['roomId']==ROOM.strip("'") and len(result['items'])==1 and result['items'][0]['room_id']==ROOM.strip("'")
  assert result['items'][0]['content_revision'] and 'completed_at' in result['items'][0]
  assert snapshot(A,EMPTY)['items']==[] and snapshot(C)=={'status':'denied'}
  assert snapshot(A2)['status']=='allowed' and snapshot(D)=={'status':'denied'}
  for table in ('wishlist_device_identities','wishlist_profiles','owl_trash_private.entries','owl_discussion_private.comments'):
   q=table if '.' in table else 'public.'+table
   client('SELECT * FROM '+q+';',expect='permission denied')
  checks.append('read-only GET-style snapshot distinguishes denied/allowed-empty; JWT uid RLS and separate subscribed outsider')
  client(f"INSERT INTO public.wishlist_items(id,room_id,text) VALUES({NEW_ITEM},{ROOM},'fixture-new');")
  assert client(f"UPDATE public.wishlist_items SET done=true WHERE id={NEW_ITEM} RETURNING completed_at IS NOT NULL;")=='t'
  client(f"UPDATE public.wishlist_items SET room_id={OTHER} WHERE id={NEW_ITEM};",expect='row-level security')
  assert client(f"DELETE FROM public.wishlist_items WHERE id={NEW_ITEM} RETURNING text;")=='fixture-new'
  # Preserve Stage's real archive snapshot and text CAS features, including discussion incarnation.
  opened=json.loads(expr(f'public.open_wish_discussion({ROOM},{ITEM})'));thread=opened['thread'];assert thread
  assert expr(f"public.save_wish_comment({ROOM},{ITEM},'{thread}',{COMMENT},'fixture-comment',0)")=='saved'
  assert expr(f"public.set_wish_reaction({ROOM},{ITEM},'{thread}','heart')")=='saved'
  assert len(json.loads(expr(f'public.wish_discussion_page({ROOM},{ITEM})'))['comments'])==1
  expected=client(f"SELECT (to_jsonb(w)-ARRAY['id','room_id','created_at','completed_at'])::text FROM public.wishlist_items w WHERE id={ITEM};")
  assert expr(f"public.move_wish_to_trash({ROOM},{ITEM},{ENTRY},'{expected}'::jsonb)")=='moved'
  assert expr(f"public.move_wish_to_trash({ROOM},{ITEM},{ENTRY},'{expected}'::jsonb)")=='moved'
  assert snapshot(A)['items']==[]
  assert expr(f"public.restore_trashed_wish({ROOM},{ENTRY})")=='restored'
  assert snapshot(A)['items'][0]['text']=='fixture-one'
  assert json.loads(expr(f'public.wish_discussion_page({ROOM},{ITEM})'))['comments'][0]['body']=='fixture-comment'
  code=client("SELECT invite_code FROM public.create_wishlist_room();")
  assert code and expr(f"public.join_wishlist_room('{code}')",A2)
  checks.append('real Stage REST CRUD, completion/CAS triggers, create/join, discussion mutation/read, archive + restored discussion')
  sql(f"DELETE FROM owl_app_gate_private.fixture_leases WHERE user_id IN ({A},{A2});")
  deny(A);deny(A2)
  sql(f"INSERT INTO owl_app_gate_private.fixture_leases VALUES({A},clock_timestamp()+interval '200 ms');")
  sql('SELECT pg_sleep(0.25);');deny(A)
  sql(f"UPDATE owl_app_gate_private.fixture_leases SET expires=clock_timestamp()+interval '60s' WHERE user_id={A};")
  assert snapshot(A)['status']=='allowed'
  sql(f"INSERT INTO public.wishlist_items(room_id,text) SELECT {EMPTY},'fixture-cap' FROM generate_series(1,501);")
  assert snapshot(A,EMPTY)=={'status':'unavailable'}
  checks.append('deny preserves all rows, actual expiry closes all paths, oversized snapshot fails without truncation')
  rollback=(here/'rollback-app-gates.sql').read_text()
  sql(rollback,expect='Stage-only locked rollback prerequisite')
  sql("UPDATE owl_app_gate_private.policy SET mode='locked',channel_id=NULL;")
  before=state()
  sql(rollback)
  assert state()==before and sql("SELECT mode FROM owl_app_gate_private.policy;")=='locked'
  assert sql("SELECT to_regprocedure('public.owl_app_gate_snapshot(uuid)') IS NULL;")=='t'
  assert sql("SELECT count(*) FROM pg_policies WHERE schemaname='public' AND permissive='RESTRICTIVE';")=='0'
  assert sql("SELECT has_function_privilege('anon','public.create_wishlist_room()','EXECUTE');")=='t'
  assert count(A,'wishlist_rooms')!='0' # approved separate reversal demonstrates old baseline, NOT rollout mode
  assert sql("SELECT jsonb_agg(jsonb_build_array(n.nspname,p.proname,oidvectortypes(p.proargtypes),md5(pg_get_functiondef(p.oid)),(SELECT string_agg(a::text,'|' ORDER BY a::text) FROM unnest(p.proacl)a)) ORDER BY n.nspname,p.proname,oidvectortypes(p.proargtypes)) FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname IN ('public','owl_trash_private','owl_discussion_private','owl_memory_private','owl_text_cas_private') AND p.prokind='f';")==baseline_catalog

  checks.append('exact rollback source gate requires locked; separately restored prior app function bodies + ACLs, only 3 policies and new snapshot dropped, all data and private gate preserved')

  print(json.dumps({'engine':run('postgres','--version'),'checks':checks,'fixture':'exact Stage catalog functions/columns/triggers, stub auth + lease only','transport':'private SCRAM IPv4 loopback' if loopback else 'private Unix socket','external_requests':0,'actual_hosted_changes':False,'rollback_fingerprints':rollback_fingerprints},indent=2))
 finally:
  if started:run('pg_ctl','-D',data,'-w','-m','fast','stop')
