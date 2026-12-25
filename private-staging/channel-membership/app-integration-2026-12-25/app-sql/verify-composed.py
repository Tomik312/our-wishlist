#!/usr/bin/env python3
"""Compose exact Stage app migration with actual identity migration on fresh local synthetic cluster only."""
from pathlib import Path
from tempfile import TemporaryDirectory
import json, os, secrets, socket, subprocess, sys, time
loopback='--loopback-scram' in sys.argv
if loopback:sys.argv.remove('--loopback-scram')
if len(sys.argv)!=4 or not __debug__:sys.exit('usage: verify-composed.py PG_BIN PG_SHARE IDENTITY_SOURCE_DIR [--loopback-scram]')
bin=Path(sys.argv[1]).resolve(); share=Path(sys.argv[2]).resolve(); identity=Path(sys.argv[3]).resolve()
here=Path(__file__).resolve().parent
LAB='postgres'; CH=-1002290321735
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
 def quote(v):
  if v is None:return "NULL"
  if isinstance(v,int):return str(v)
  return "'"+v.replace("'","''")+"'"
 def sid(s):return uid(100+int(s[-13:-1]))
 def claims(u):
  return {'iss':'https://sjdypwutolbovmjkmcas.supabase.co/auth/v1','sub':u.strip("'"),'session_id':sid(u).strip("'"),'aud':'authenticated','role':'authenticated','is_anonymous':True,'exp':int(time.time())+600}
 def client(q,s=A,role='authenticated',expect=None):return sql(f"SET ROLE {role}; SET request.jwt.claims="+quote(json.dumps(claims(s)))+';'+q,expect=expect)
 def svc(name,*args):
  raw=sql('SET ROLE service_role; SELECT public.'+name+'('+','.join(map(quote,args))+');')
  return json.loads(raw) if raw else None
 def bind(s,tg,receipt):return svc('owl_app_gate_bind',s.strip("'"),sid(s).strip("'"),tg,receipt,int(time.time()))
 def reserve(b):return svc('owl_app_gate_reserve',b['sessionId'],b['actorKey'],b['bindingVersion'],CH,2,300000,5000)
 def finish(b,t,outcome='member',upstream=None):return svc('owl_app_gate_finish',b['sessionId'],b['actorKey'],b['bindingVersion'],CH,2,300000,t['id'],t['startedAtMs'],t['deadlineAtMs'],outcome,upstream)
 def status(s):return svc('owl_app_gate_status',s.strip("'"),sid(s).strip("'"),CH,2,300000)

 def expr(x,s=A):return client('SELECT '+x+';',s)
 def count(s,t):return client('SELECT count(*) FROM public.'+t+';',s)
 def snapshot(s,r=ROOM):return json.loads(client(f'BEGIN READ ONLY;SELECT public.owl_app_gate_snapshot({r});COMMIT;',s))
 def state():return sql("SELECT jsonb_build_array((SELECT count(*) FROM public.wishlist_rooms),(SELECT count(*) FROM public.wishlist_members),(SELECT jsonb_agg(to_jsonb(w) order by w.id) FROM public.wishlist_items w),(SELECT jsonb_agg(to_jsonb(e) order by e.entry_id) FROM owl_trash_private.entries e),(SELECT jsonb_agg(to_jsonb(t) order by t.id) FROM owl_discussion_private.threads t),(SELECT jsonb_agg(to_jsonb(c) order by c.id) FROM owl_discussion_private.comments c),(SELECT jsonb_agg(to_jsonb(r) order by r.author_account) FROM owl_discussion_private.reactions r));")
 def deny(s,room=ROOM):
  before=state()
  assert [count(s,t) for t in ('wishlist_rooms','wishlist_members','wishlist_items')]==['0','0','0']
  assert snapshot(s,room)=={'status':'denied'} and snapshot(s,EMPTY)=={'status':'denied'}
  client(f"INSERT INTO public.wishlist_items(id,room_id,text) VALUES({NEW_ITEM},{room},'fixture');",s,expect='row-level security')
  assert client(f"UPDATE public.wishlist_items SET text='changed' WHERE id={ITEM} RETURNING id;",s)==''
  assert client(f"DELETE FROM public.wishlist_items WHERE id={ITEM} RETURNING id;",s)==''
  client("SELECT public.create_wishlist_room();",s,expect='Subscription admission required')
  client("SELECT public.join_wishlist_room('WRONG');",s,expect='Subscription admission required')
  assert expr(f'public.wish_trash_available({room})',s)=='f'
  assert client(f'SELECT * FROM public.list_wish_trash({room});',s)=='' and client(f'SELECT * FROM owl_trash_private.read_page({room},NULL,NULL);',s)==''
  assert expr(f"public.move_wish_to_trash({room},{ITEM},{ENTRY},'{{}}')",s)=='unavailable'
  assert expr(f'public.restore_trashed_wish({room},{ENTRY})',s)=='unavailable'
  assert expr(f'owl_trash_private.lock_entry({room},{ENTRY})',s)==''
  assert expr(f'public.open_wish_discussion({room},{ITEM})',s)=='' and expr(f'public.wish_discussion_page({room},{ITEM})',s)==''
  assert expr(f'owl_discussion_private.page({room},{ITEM},NULL,NULL)',s)==''
  assert expr(f"owl_discussion_private.mutate({room},{ITEM},NULL,'open',NULL,NULL,NULL)",s)=='unavailable'
  assert expr(f"public.save_wish_comment({room},{ITEM},NULL,{COMMENT},'fixture',0)",s)=='unavailable'
  assert expr(f'public.remove_wish_comment({room},{ITEM},NULL,{COMMENT},1)',s)=='unavailable'
  assert expr(f"public.set_wish_reaction({room},{ITEM},NULL,'heart')",s)=='unavailable'
  assert state()==before
 run('initdb','-D',data,*(['-L',share] if share else []),'--username=postgres','--locale=C','--encoding=UTF8',
     *(['--auth-local=reject','--auth-host=scram-sha-256','--pwfile',pw] if loopback else ['--auth-local=trust','--auth-host=reject']),'--no-instructions')
 assert "'" not in str(sock)
 with (data/'postgresql.conf').open('a') as f:
  f.write(("\nlisten_addresses='127.0.0.1'\nport=%s\nunix_socket_directories=''\n"%port) if loopback else ("\nlisten_addresses=''\nunix_socket_directories='%s'\nunix_socket_permissions=0700\n"%sock))
 started=False
 try:
  run('pg_ctl','-D',data,'-l',d/'log','-t','10','-w','start');started=True
  assert sql('SHOW listen_addresses;')==('127.0.0.1' if loopback else '')
  sql('CREATE ROLE anon NOLOGIN; CREATE ROLE authenticated NOLOGIN; CREATE ROLE service_role NOLOGIN;')
  # Compose exact catalog table/function/ACL fixture with identity's Auth and diagnostic stubs.
  # Only test fixture is edited in memory; both actual migration files execute byte-for-byte unchanged.
  blank=(here/'local-catalog-fixture.sql').read_text()
  assert "CREATE SCHEMA owl_app_gate_private;" in blank and "CREATE SCHEMA auth;" in blank
  boot=(identity/'bootstrap-fixture.sql').read_text()
  auth_part=boot[boot.index('CREATE SCHEMA auth;'):boot.index('CREATE TABLE public.wishlist_rooms')]
  diag_part=boot[boot.index('CREATE SCHEMA owl_owner_native_gate;'):]
  diag_part=diag_part.replace('00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000099')
  fixture=blank[:blank.index('CREATE SCHEMA owl_app_gate_private;')] 
  fixture=fixture.replace('owl_exact_stage_local_lab','postgres',1)
  fixture=fixture[:fixture.index('CREATE SCHEMA auth;')]+auth_part+'\nGRANT USAGE ON SCHEMA auth TO authenticated,anon,service_role;\n'+fixture[fixture.index('CREATE SCHEMA extensions;'):]
  # Extra partial indexes were appended after the stub; preserve exact app fixtures.
  idx=blank.index('CREATE UNIQUE INDEX owl_discussion_archive')
  fixture+=blank[idx:]+diag_part
  sql("SET owl.exact_stage_local='fixture-only';"+fixture)
  migration=(identity/'app-gate-stage.sql').read_text();activation=(identity/'activate-stage-only.sql').read_text()
  sql(migration)
  sql(activation,expect='Stage app-path or realtime publication guard missing')
  sql((here/'staging-app-gates.sql').read_text())
  assert sql("SELECT mode||':'||generation FROM owl_app_gate_private.policy;")=='locked:1'
  assert snapshot(A)=={'status':'denied'} and expr('owl_app_gate_private.has_admission()')=='f'
  sql('CREATE PUBLICATION owl_fixture_realtime FOR TABLE public.wishlist_items;')
  sql(activation,expect='Stage app-path or realtime publication guard missing')
  sql('DROP PUBLICATION owl_fixture_realtime;')
  sql(activation)
  checks.append('actual activation refuses missing app migration and existing item publication; locked before fully guarded Stage fixture')
  assert sql("SELECT mode||':'||generation FROM owl_app_gate_private.policy;")=='required:2'
  assert sql("SELECT count(*) FROM auth.users;")=='1'
  for u in (A,A2,B,C,D):
   sql(f"INSERT INTO auth.users VALUES({u},'authenticated',true,NULL,NULL); INSERT INTO auth.sessions(id,user_id) VALUES({sid(u)},{u});")
  deny(A);deny(B);deny(D)
  aa=bind(A,11,'a'*64); a2=bind(A2,11,'b'*64); bb=bind(B,22,'c'*64)
  assert aa and a2 and bb and aa['actorKey']==a2['actorKey'] and aa['actorKey']!=bb['actorKey']
  assert sql("SELECT count(*) FROM public.wishlist_device_identities;")=='0'
  assert snapshot(A)=={'status':'denied'}
  r=reserve(aa);assert r
  assert reserve(a2) is None and finish(aa,r)['applied']
  assert status(A)['status']==status(A2)['status']=='member'
  assert sql("SELECT count(*) FROM public.wishlist_device_identities;")=='2'
  assert status(B)['status']=='unavailable'
  t=reserve(bb);assert t and finish(bb,t,'not_member')=={'applied':True,'leaseUntilMs':None}
  assert status(B)['status']=='not_member' and sql("SELECT count(*) FROM public.wishlist_device_identities;")=='2'
  assert bind(C,33,'d'*64) is None
  time.sleep(2.1)
  t=reserve(bb);assert t and finish(bb,t)['applied']
  assert sql("SELECT count(*) FROM public.wishlist_device_identities;")=='3'
  assert snapshot(A)=={'status':'denied'} # subscription does not create/join a room
  assert sql("SELECT count(*) FROM public.wishlist_rooms;")=='0'
  # No Edge register, metadata inserted only by actual positive CAS. Direct creation then same-account join.
  roomrow=client("SELECT row_to_json(r) FROM public.create_wishlist_room() r;")
  info=json.loads(roomrow); room=quote(info['room_id']);code=info['invite_code']
  assert expr(f"public.join_wishlist_room({quote(code)})",A2)==info['room_id']
  assert snapshot(B,room)=={'status':'denied'}
  assert expr(f"public.join_wishlist_room({quote(code)})",B)==info['room_id'] # capacity counts A/A2 as one account
  assert snapshot(A,room)['items']==[] and snapshot(A2,room)['items']==[] and snapshot(B,room)['items']==[]
  client(f"INSERT INTO public.wishlist_items(id,room_id,text) VALUES({ITEM},{room},'fixture-composed');")
  assert len(snapshot(A2,room)['items'])==1 and len(snapshot(B,room)['items'])==1
  assert client(f"UPDATE public.wishlist_items SET done=true WHERE id={ITEM} RETURNING completed_at IS NOT NULL;",A2)=='t'
  thread=json.loads(expr(f'public.open_wish_discussion({room},{ITEM})',A2))['thread']
  assert expr(f"public.save_wish_comment({room},{ITEM},'{thread}',{COMMENT},'fixture-comment',0)",A2)=='saved'
  assert expr(f"public.set_wish_reaction({room},{ITEM},'{thread}','heart')",B)=='saved'
  expected=client(f"SELECT (to_jsonb(w)-ARRAY['id','room_id','created_at','completed_at'])::text FROM public.wishlist_items w WHERE id={ITEM};")
  assert expr(f"public.move_wish_to_trash({room},{ITEM},{ENTRY},'{expected}'::jsonb)")=='moved'
  assert snapshot(A2,room)['items']==[]
  assert expr(f'public.restore_trashed_wish({room},{ENTRY})',B)=='restored'
  assert json.loads(expr(f'public.wish_discussion_page({room},{ITEM})',B))['comments'][0]['body']=='fixture-comment'
  checks.append('actual native identity + exact Stage gate migrations compose; positive CAS alone writes minimal map; direct same-account A/A2 join then partner B; snapshot, CRUD, discussion and archive restored without Edge register')
  # Revocation and expiry using real service RPCs, no editing actor_state.
  time.sleep(2.1)
  t=reserve(a2);assert t
  previous=status(A)['expiresAtMs']
  assert finish(a2,t,'unavailable')['leaseUntilMs']==previous
  time.sleep(2.1)
  t=reserve(a2);assert t and finish(a2,t,'not_member')=={'applied':True,'leaseUntilMs':None}
  assert snapshot(A,room)==snapshot(A2,room)=={'status':'denied'} and snapshot(B,room)['status']=='allowed'
  before=state()
  deny(A,room);deny(A2,room);deny(D,room)
  client(f"SELECT public.create_wishlist_room();",A,expect='Subscription admission required')
  client(f"SELECT public.join_wishlist_room({quote(code)});",A2,expect='Subscription admission required')
  assert expr(f"public.move_wish_to_trash({room},{ITEM},{ENTRY},'{expected}'::jsonb)",A)=='unavailable'
  assert expr(f"public.restore_trashed_wish({room},{ENTRY})",A2)=='unavailable'
  assert expr(f"public.wish_discussion_page({room},{ITEM})",A2)==''
  assert expr(f"public.set_wish_reaction({room},{ITEM},'{thread}','heart')",A2)=='unavailable'
  assert state()==before
  time.sleep(2.1)
  t=reserve(aa);assert t and finish(aa,t,upstream=int(time.time()*1000)+350)['applied']
  assert snapshot(A2,room)['status']=='allowed'
  time.sleep(.4);assert snapshot(A,room)=={'status':'denied'}
  deny(A,room);deny(A2,room)
  sql("UPDATE owl_app_gate_private.policy SET mode='locked',channel_id=NULL,generation=3;")
  assert snapshot(B,room)=={'status':'denied'} and state()==before
  checks.append('actual scoped service CAS transient unchanged lease, negative shared revoke, short upstream expiry, policy lock; no guarded side effects and old fixture data unchanged')
  assert sql('SELECT count(*) FROM owl_owner_native_gate.binding;')=='0' and sql('SELECT count(*) FROM owl_stage_member_private.slots;')=='2'
  print(json.dumps({'engine':run('postgres','--version'),'checks':checks,'fixture':'actual identity + exact app migrations; synthetic Auth claims/session and metadata only','external_requests':0,'actual_hosted_changes':False},indent=2))
 finally:
  if started:run('pg_ctl','-D',data,'-w','-m','fast','stop')
