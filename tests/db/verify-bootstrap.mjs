// Isolated in-memory PostgreSQL check; never connects to Supabase.
import {createRequire} from 'node:module';
import {resolve} from 'node:path';
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';
const load = createRequire(process.env.OWL_DB_TEST_DEPS ? resolve(process.env.OWL_DB_TEST_DEPS, 'package.json') : import.meta.url);
const {PGlite} = load('@electric-sql/pglite');
const {pgcrypto} = load('@electric-sql/pglite/contrib/pgcrypto');
import {readFile,readdir} from 'node:fs/promises';
import {strict as assert} from 'node:assert';
const root=fileURLToPath(new URL('../..',import.meta.url));
const bootstrap=await readFile(root+'/supabase_setup.sql','utf8');
const files=(await readdir(root+'/supabase/migrations')).filter(f=>f.endsWith('.sql')).sort();
// The first three files were recovered verbatim from stored migration DDL.
const recovered = {
  "20261220101527_wishlist_realtime_indexes_and_access.sql": "a8f9019a289f3f7ea258249813a48fda641fb88f473b3b53de378a15973e8bac",
  "20261220101648_wishlist_rooms_owner_index.sql": "ac4aee20bb98dd8cbd2cae3837d95c691db6a0a72859f48d974e09c483a66256",
  "20261220110846_add_telegram_profiles_notifications.sql": "ad8b3b8ff1d59718c2ba6a31e009785e932e02ccfd1fda7ffb7392413e824ff4"
};
const known = [...Object.keys(recovered),
  '20261220223557_add_wishlist_item_url.sql',
  '20261220223856_tighten_wishlist_item_url_constraint.sql',
  '20261220231604_add_wishlist_item_description.sql',
  '20261220235359_add_wishlist_item_priority.sql',
  '20261221012703_harden_wishlist_table_grants.sql',
  '20261221093437_add_account_active_room.sql'
];
assert.deepEqual(files.slice(0, known.length), known, 'Known migration history missing or reordered');
for (const [file, digest] of Object.entries(recovered)) {
  const sql = (await readFile(root+'/supabase/migrations/'+file,'utf8')).replace(/\r\n/g, '\n');
  assert.equal(createHash('sha256').update(sql).digest('hex'), digest, 'Recovered DDL differs: '+file);
}
let pg=await PGlite.create({extensions:{pgcrypto}});
const meta={}; let stage='';
const actions=[];
const ok=(s)=>actions.push(s);
const e=async(str)=>await pg.exec(str);
const q=async(str,p=[])=> (await pg.query(str,p)).rows;
const val=async(str,p=[])=>Object.values((await q(str,p))[0])[0];
try{
  stage='setup mock Supabase auth and publication';
  meta.version=await val('show server_version');
  meta.engine=await val("select version()");
  await e(`create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls;
         create schema auth; create schema extensions; create table auth.users (id uuid primary key);
         create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
         grant usage on schema auth to authenticated; grant execute on function auth.uid() to authenticated;
         create publication supabase_realtime;`);
  stage='migrations-only empty database';
  let firstError;
  try {await e(await readFile(root+'/supabase/migrations/'+files[0],'utf8'));}
  catch(err) {firstError={code:err.code,message:err.message,file:files[0]};}
  assert.equal(firstError?.code,'42P01'); meta.migrationsOnly=firstError;
  stage='unmodified bootstrap';
  await e(bootstrap); ok('bootstrap ran verbatim with pgcrypto');
  async function catalog(){
     return {
       rls: await q("select c.relname,c.relrowsecurity from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and c.relkind='r' order by 1"),
       policies: await q("select tablename, policyname, cmd from pg_policies where schemaname='public' order by 1,2"),
       grants: await q("select table_name,grantee,string_agg(privilege_type,',' order by privilege_type) privs from information_schema.table_privileges where table_schema='public' and grantee in('anon','authenticated','service_role') group by 1,2 order by 1,2"),
       rpc: await q("select p.proname,o.rolname as owner,p.prosecdef,p.proconfig, has_function_privilege('authenticated',p.oid,'execute') as authenticated,has_function_privilege('anon',p.oid,'execute') as anon from pg_proc p join pg_namespace n on n.oid=p.pronamespace join pg_roles o on o.oid=p.proowner where n.nspname='public' and p.proname in ('create_wishlist_room','join_wishlist_room') order by 1"),
       indices: await q("select indexname from pg_indexes where schemaname='public' order by indexname"),
       publication: await q("select tablename from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' order by 1"),
       constraints: await q("select conname,pg_get_constraintdef(oid) as def from pg_constraint where conrelid='public.wishlist_items'::regclass order by conname"),
       comments: await q("select attname as column,col_description(attrelid,attnum) as comment from pg_attribute where (attrelid='public.wishlist_items'::regclass and attname='priority' or attrelid='public.wishlist_profiles'::regclass and attname='active_room_id') order by 1")
     };
  }
  const bootCat=await catalog();
  stage='all repository migrations in lexical order';
  for(const name of files) {await e(await readFile(root+'/supabase/migrations/'+name,'utf8')); }
  ok(`all ${files.length} repository migrations ran verbatim after bootstrap`);
  const report=await catalog();
  meta.differentAfterMigrations=Object.keys(bootCat).filter(k=>JSON.stringify(bootCat[k])!==JSON.stringify(report[k]));
  meta.catalog=report;
  const indexNames = report.indices.map(row => row.indexname);
  for (const index of ['wishlist_items_room_id_created_at_idx','wishlist_members_user_id_idx','wishlist_rooms_created_by_idx'])
    assert.ok(indexNames.includes(index), 'Missing history index: '+index);
  assert.ok(!indexNames.includes('wishlist_profiles_telegram_id_idx'), 'Superseded duplicate index must stay removed');
  assert.equal(report.rls.length,5); assert.ok(report.rls.every(r=>r.relrowsecurity));
  assert.equal(report.policies.length,6); assert.deepEqual(report.publication.map(x=>x.tablename),['wishlist_items']);
  assert.deepEqual(report.rpc.map(f=>f.proname),['create_wishlist_room','join_wishlist_room']);
  assert.ok(report.rpc.every(f=>f.prosecdef && f.authenticated && !f.anon && f.proconfig?.includes('search_path=""')));
  const operations=['SELECT','INSERT','UPDATE','DELETE','TRUNCATE','REFERENCES','TRIGGER','MAINTAIN'];
  const expectedAuthenticated={wishlist_rooms:['SELECT'],wishlist_members:['SELECT'],wishlist_items:['SELECT','INSERT','UPDATE','DELETE'],wishlist_profiles:[],wishlist_device_identities:[]};
  for(const [table,allowed] of Object.entries(expectedAuthenticated)) for(const role of ['anon','authenticated']) for(const operation of operations){
    const effective=await val('select has_table_privilege($1,$2,$3)',[role,'public.'+table,operation]);
    assert.equal(effective,role==='authenticated' && allowed.includes(operation),`${role} ${table} ${operation}`);
  }
  ok('5 tables with RLS, 6 policies, 2 expected role-gated RPCs, items in publication; anon no table ACL and browser role no direct profile/identity ACL');
  const [u1,u2,u3,u4]=[1,2,3,4].map(n=>'00000000-0000-4000-8000-00000000000'+n);
  for(const u of [u1,u2,u3,u4]) await q("insert into auth.users(id) values($1)",[u]);
  for(const [u,t] of [[u1,1001],[u2,1002],[u3,1003],[u4,1001]]) await q('insert into public.wishlist_device_identities(user_id,telegram_id) values($1,$2)',[u,t]);
  const asUser=async(u)=>{await e('reset role'); await q("select set_config('request.jwt.claim.sub',$1,false)",[u]); await e('set role authenticated'); };
  stage='member lifecycle';
  await asUser(u1);
  const a=(await q('select * from public.create_wishlist_room()'))[0]; assert.ok(a.room_id); assert.equal(a.invite_code.length,10);
  const clientUuid='00000000-0000-4000-8000-000000000099';
  const id=await val("insert into public.wishlist_items(id,room_id,text,description,priority,url) values($1,$2,'test fixture','optional',3,'https://example.test/item') returning id",[clientUuid,a.room_id]);
  assert.equal(id,clientUuid);
  let duplicateCode;
  try {await q("insert into public.wishlist_items(id,room_id,text) values($1,$2,'retry fixture')",[clientUuid,a.room_id]);} catch(err){duplicateCode=err.code;}
  assert.equal(duplicateCode,'23505');
  assert.equal(await val('select count(*)::int from public.wishlist_items'),1);
  assert.equal(await val('select text from public.wishlist_items where id=$1 and room_id=$2',[id,a.room_id]),'test fixture');
  ok('owner created a room and wish with supplied UUID; duplicate key rejected without overwrite');
  await asUser(u2); assert.equal(await val('select count(*)::int from public.wishlist_items'),0); assert.equal(await val('select count(*)::int from public.wishlist_rooms'),0);
  assert.equal(await val('select public.join_wishlist_room($1)',[a.invite_code]),a.room_id);
  assert.equal(await val('select count(*)::int from public.wishlist_items'),1);
  assert.equal(await val('select count(*)::int from public.wishlist_members'),1);
  assert.equal(await val('update public.wishlist_items set done=true where id=$1 returning done',[id]),true);
  ok('second account saw zero rooms/items prior to invitation, joined, saw the wish and could update it; sees own membership only');
  await asUser(u1); assert.equal(await val('select done from public.wishlist_items where id=$1',[id]),true);
  await asUser(u3); assert.equal(await val('select count(*)::int from public.wishlist_items'),0);
  let cap=false; try{await q('select public.join_wishlist_room($1)',[a.invite_code]);}catch(err){cap=err.code==='P0001' && /два участника/u.test(err.message);} assert.ok(cap);
  ok('third synthetic account remained outside on normal join to full two-account room');
  await asUser(u4); assert.equal(await val('select public.join_wishlist_room($1)',[a.invite_code]),a.room_id);
  assert.equal(await val('select count(*)::int from public.wishlist_items'),1); ok('second synthetic device bound to same Telegram ID could join the two-account room');
  stage='bootstrap replay with existing fixtures'; await e('reset role');
  await e(bootstrap); assert.deepEqual(await catalog(),report);
  await asUser(u1); assert.equal(await val('select done from public.wishlist_items where id=$1',[id]),true); ok('repeat bootstrap preserved catalog and synthetic wish after migrations');
  stage='cold restore of this synthetic PGlite datadir';
  await e('reset role');
  const snapshot = await pg.dumpDataDir('none');
  await pg.close();
  pg = await PGlite.create({extensions:{pgcrypto}, loadDataDir:snapshot});
  assert.deepEqual(await catalog(), report);
  await asUser(u1); assert.equal(await val('select count(*)::int from public.wishlist_items where id=$1 and done and priority=3',[id]),1);
  await asUser(u2); assert.equal(await val('select count(*)::int from public.wishlist_items where id=$1',[id]),1);
  await asUser(u3); assert.equal(await val('select count(*)::int from public.wishlist_items'),0);
  ok('fresh PGlite instance restored synthetic snapshot, catalog, member changes and outsider isolation');
  await asUser(u2); assert.equal(await val('delete from public.wishlist_items where id=$1 returning id',[id]),id); await asUser(u1);
  assert.equal(await val('select count(*)::int from public.wishlist_items'),0); ok('member deletion of synthetic fixture visible to original account');
  console.log(JSON.stringify({ok:true,actions,...meta},null,2));
} catch(err){ console.log(JSON.stringify({ok:false,stage,actions,meta,error:{message:err.message,code:err.code,detail:err.detail,hint:err.hint}},null,2)); process.exitCode=1; }
finally {await pg.close();}
