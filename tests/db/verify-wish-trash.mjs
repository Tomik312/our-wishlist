// Run from the repository root; this file never opens a network connection.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readFile,readdir } from 'node:fs/promises';
const here=dirname(fileURLToPath(import.meta.url)), root=resolve(here,'../..');
const require=createRequire(resolve(process.env.OWL_DB_TEST_DEPS || resolve(root,'tests/db'),'package.json'));
const {PGlite}=require('@electric-sql/pglite'), {pgcrypto}=require('@electric-sql/pglite/contrib/pgcrypto');
const pg=await PGlite.create({extensions:{pgcrypto}}), results=[];
const exec=s=>pg.exec(s), q=async(s,p=[]) => (await pg.query(s,p)).rows;
const val=async(s,p=[]) => Object.values((await q(s,p))[0])[0];
const admin=()=>exec('reset role');
async function member(u){await admin();await q("select set_config('request.jwt.claim.sub',$1,false)",[u]);await exec('set role authenticated')}
const uid=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const A=uid(1),B=uid(2),X=uid(3);
const active=id=>val('select count(*)::int from public.wishlist_items where id=$1',[id]);
const snapshot=id=>val('select to_jsonb(w) from public.wishlist_items w where id=$1',[id]);
const list=(r,...cursor)=>q('select * from public.list_wish_trash($1,$2,$3)',[r,...(cursor.length?cursor:[null,null])]);
const ops=new Map();let seq=2000;
const op=id=>{if(!ops.has(id))ops.set(id,uid(seq++));return ops.get(id)};
const expected=(note='Synthetic fixture',extra={})=>({text:note,description:'Original note',url:'https://example.test/fixture',done:true,priority:3,category_id:'culture',planned_for:'2028-02-29',estimated_price_kopecks:0,...extra});
const move=(r,id,entry=op(id),input=expected())=>val('select public.move_wish_to_trash($1,$2,$3,$4)',[r,id,entry,JSON.stringify(input)]);
const available=(r)=>val('select public.wish_trash_available($1)',[r]);
const restore=(r,entry)=>val('select public.restore_trashed_wish($1,$2)',[r,entry]);
const add=(r,id,note='Synthetic fixture')=>q("insert into public.wishlist_items(id,room_id,text,done,url,description,priority,category_id,planned_for,estimated_price_kopecks,created_at) values ($1,$2,$3,true,'https://example.test/fixture','Original note',3,'culture','2028-02-29',0,'2026-01-02T03:04:05.123456Z') returning id",[id,r,note]);
const policy=()=>q("select schemaname,tablename,policyname,roles,cmd,qual,with_check from pg_policies where schemaname='public' order by tablename,policyname");
try {
 await exec("create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls; create schema auth; create schema extensions; create table auth.users(id uuid primary key);create table auth.sessions(id uuid primary key); create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$; grant usage on schema auth to authenticated; grant execute on function auth.uid() to authenticated; create publication supabase_realtime;");
 await exec(await readFile(resolve(root,'supabase_setup.sql'),'utf8'));
 const files=(await readdir(resolve(root,'supabase/migrations'))).filter(f=>f.endsWith('.sql')).sort();
 const cut=files.findIndex(f=>f.endsWith('_wish_trash_without_auto_purge.sql'));
 assert.notEqual(cut,-1);
 for(const f of files.slice(0,cut))await exec(await readFile(resolve(root,'supabase/migrations',f),'utf8'));
 const catalogFile=async name=>(await q(await readFile(resolve(root,'docs/release/wish-trash',name),'utf8')))[0];
 const allGates=row=>{for(const [key,value] of Object.entries(row))if(!key.endsWith('_digest'))assert.equal(value,true,key);};
 const before=await catalogFile('baseline-catalog.sql');
 allGates(before);allGates(await catalogFile('preflight.sql'));
 const policiesBefore=await policy();
 const currentAppTables=['wishlist_items','wishlist_members','wishlist_rooms','wishlist_device_identities','wishlist_profiles'];
 const acl=()=>q("select relname,relacl::text,relrowsecurity from pg_class where relnamespace='public'::regnamespace and relname=any($1) order by relname",[currentAppTables]);
 const oldAcl=await acl();
 for(const f of files.slice(cut))await exec(await readFile(resolve(root,'supabase/migrations',f),'utf8'));
 allGates(await catalogFile('postflight.sql'));
 assert.deepEqual(await catalogFile('baseline-catalog.sql'),before);
 assert.deepEqual(await policy(),policiesBefore);assert.deepEqual(await acl(),oldAcl);
 assert.deepEqual(await q("select schemaname,tablename from pg_publication_tables where pubname='supabase_realtime'"),[{schemaname:'public',tablename:'wishlist_items'}]);
 for(const role of ['anon','authenticated'])for(const op of ['SELECT','INSERT','UPDATE','DELETE','TRUNCATE']) assert.equal(await val("select has_table_privilege($1,'owl_trash_private.entries',$2)",[role,op]),false);
 for(const fn of ['public.move_wish_to_trash(uuid,uuid,uuid,jsonb)','public.restore_trashed_wish(uuid,uuid)','public.list_wish_trash(uuid,timestamptz,uuid)','public.wish_trash_available(uuid)']){
  assert.equal(await val('select has_function_privilege($1,$2,$3)',['anon',fn,'EXECUTE']),false);
  assert.equal(await val('select prosecdef from pg_proc where oid=$1::regprocedure',[fn]),false);
 }
 results.push('Existing active-table policies/publication unchanged; no browser table privileges or guest RPCs; both active mutations run as invoker.');
 for(const [i,u] of [A,B,X].entries()){await q('insert into auth.users values($1)',[u]);await q('insert into public.wishlist_device_identities(user_id,telegram_id) values($1,$2)',[u,2000+i]);}
 await member(A);const {room_id:r,invite_code:invite}=(await q('select * from public.create_wishlist_room()'))[0];
 await member(B);assert.equal(await val('select public.join_wishlist_room($1)',[invite]),r);
 await member(X);const other=(await q('select * from public.create_wishlist_room()'))[0].room_id;
 const id=uid(40);
 await member(A);await add(r,id);const original=await snapshot(id);
 await member(X);assert.equal(await available(r),false);assert.equal(await move(r,id),'unavailable');
 await member(A);assert.equal(await available(r),true);
 await exec('set role anon');await assert.rejects(available(r),{code:'42501'});await member(A);
 for(const f of ['text','description','url','done','priority','category_id','planned_for','estimated_price_kopecks']){
  const missing=expected(); delete missing[f]; assert.equal(await move(r,id,op(id),missing),'conflict');
 }
 assert.equal(await move(r,id,op(id),expected('Synthetic fixture',{estimated_price_kopecks:null})),'conflict');
 await member(B);await q('update public.wishlist_items set planned_for=$1 where id=$2',['2028-03-01',id]);
 await member(A);assert.equal(await move(r,id),'conflict');assert.equal(await active(id),1);assert.deepEqual(await list(r),[]);
 await member(B);await q('update public.wishlist_items set planned_for=$1 where id=$2',['2028-02-29',id]);
 await member(A);assert.equal(await move(r,id),'moved');
 await member(B);assert.equal(await move(r,id),'moved');assert.equal(await active(id),0);
 const [entry]=await list(r);assert.equal(entry.entry_id,op(id));
 assert.equal(await move(r,uid(41),entry.entry_id),'conflict');
 assert.equal(await move(r,id,uid(888)),'unavailable');assert.deepEqual(Object.keys(entry).sort(),['deleted_at','entry_id','title']);
 await member(X);assert.deepEqual(await list(r),[]);assert.equal(await restore(r,entry.entry_id),'unavailable');assert.equal(await restore(other,entry.entry_id),'unavailable');
 await member(B);assert.equal(await restore(r,entry.entry_id),'restored');assert.deepEqual(await snapshot(id),original);
 await member(A);assert.deepEqual(await list(r),[]);assert.equal(await restore(r,entry.entry_id),'restored');assert.deepEqual(await snapshot(id),original);
 assert.equal(await move(r,id),'restored');assert.equal(await active(id),1);
 await admin();assert.equal(await val('select count(*)::int from owl_trash_private.entries where snapshot is not null'),0);
 await member(A);
 results.push('Stale plan or estimated price and all eight missing-field cases keep the wish intact. Reusing the request ID before and after restore does not remove a restored row.');
 results.push('Explicit move disappears for both members; outsider and wrong room see nothing; opposite partner restores every field, original UUID and timestamp; replays are non-destructive.');
 const legacy=await q('delete from public.wishlist_items where room_id=$1 and id=$2 returning id',[r,id]);
 assert.deepEqual(legacy,[{id}]);assert.deepEqual(await list(r),[]);
 await member(B);assert.equal(await active(id),0);
 results.push('Intentional legacy DELETE ... RETURNING id neither retains the wish nor recreates a consumed archive copy.');
 await member(A);ops.delete(id);await add(r,id);await exec('begin');assert.equal(await move(r,id),'moved');await exec('rollback');
 assert.deepEqual(await list(r),[]);assert.deepEqual(await snapshot(id),original);
 assert.equal(await move(r,id),'moved');const [second]=await list(r);
 // A forward hotfix may stop only new moves, preserving both members' recovery path.
 await admin();await exec('revoke execute on function public.move_wish_to_trash(uuid,uuid,uuid,jsonb) from authenticated');
 await member(A);await assert.rejects(move(r,id),{code:'42501'});
 await member(B);assert.deepEqual((await list(r)).map(x=>x.entry_id),[second.entry_id]);
 await exec('begin');assert.equal(await restore(r,second.entry_id),'restored');await exec('rollback');
 await admin();await exec('grant execute on function public.move_wish_to_trash(uuid,uuid,uuid,jsonb) to authenticated');
 results.push('Release preflight/postflight match; recovery-only revocation denies new moves while preserving partner list and restore.');
 await member(B);await exec('begin');assert.equal(await restore(r,second.entry_id),'restored');await exec('rollback');
 assert.equal(await active(id),0);assert.deepEqual((await list(r)).map(x=>x.entry_id),[second.entry_id]);
 await add(r,id,'Independent active copy');assert.equal(await restore(r,second.entry_id),'conflict');
 assert.equal((await snapshot(id)).text,'Independent active copy');assert.equal((await list(r)).length,1);
 await q('delete from public.wishlist_items where room_id=$1 and id=$2 returning id',[r,id]);
 assert.equal((await list(r)).length,1);assert.equal(await restore(r,second.entry_id),'restored');assert.deepEqual(await snapshot(id),original);
 results.push('Both operations roll back atomically. An occupied UUID preserves both versions; it never overwrites an active wish.');
 // Empty optional values may be normalized client-side; the stored source remains exact.
 const nilId=uid(512);await q('insert into public.wishlist_items(id,room_id,text) values($1,$2,$3)',[nilId,r,'Optional fields omitted']);
 const nilOrig=await snapshot(nilId);
 const nilExpected={text:nilOrig.text,description:'',url:'',done:nilOrig.done,priority:nilOrig.priority,category_id:null,planned_for:null,estimated_price_kopecks:null};
 await exec("set timezone='Pacific/Honolulu'");
 assert.equal(await move(r,nilId,op(nilId),nilExpected),'moved');
 await exec("set timezone='Asia/Tokyo'");assert.equal(await restore(r,op(nilId)),'restored');
 await exec("set timezone='UTC'");assert.deepEqual(await snapshot(nilId),nilOrig);
 await member(A);ops.delete(id);assert.equal(await move(r,id),'moved');const [held]=await list(r);
 await admin();await q('delete from public.wishlist_members where room_id=$1 and user_id=$2',[r,B]);
 await member(B);assert.deepEqual(await list(r),[]);assert.equal(await restore(r,held.entry_id),'unavailable');
 assert.equal(await available(r),false); assert.equal(await move(r,id,uid(812)),'unavailable');
 await member(A);assert.equal((await list(r)).length,1);assert.equal(await active(id),0);
 results.push('Real membership revocation immediately closes archive list, snapshot and restore; still-joined partner retains access.');
 // Same timestamps exercise stable keyset pagination. No browser role can set these timestamps.
 for(let i=100;i<132;i++){await add(r,uid(i));assert.equal(await move(r,uid(i)),'moved')}
 await admin();await q("update owl_trash_private.entries set deleted_at='2026-02-01T10:00:00Z' where room_id=$1",[r]);
 await member(A);const page1=await list(r);assert.equal(page1.length,30);
 const last=page1.at(-1), page2=await list(r,last.deleted_at,last.entry_id);
 assert.equal(page2.length,3);assert.equal(new Set([...page1,...page2].map(x=>x.entry_id)).size,33);
 assert.deepEqual(await list(r,null,last.entry_id),[]);
 results.push('Bounded pagination covers 33 fixtures with identical timestamps without duplicates or missing records.');
 await admin();await q('delete from public.wishlist_rooms where id=$1',[r]);
 assert.equal(await val('select count(*)::int from owl_trash_private.entries where room_id=$1',[r]),0);
 await member(A);assert.deepEqual(await list(r),[]);assert.equal(await restore(r,held.entry_id),'unavailable');
 results.push('Erasing the room through the existing administrative lifecycle removes its archive too; no orphan copy or room resurrection.');
 console.log(JSON.stringify({ok:true,engine:'PGlite synthetic single-session PostgreSQL',migrations:files.length,checks:results},null,2));
}finally{await pg.close()}
