// Isolated in-memory PGlite. Actual baseline SQL, synthetic account IDs; no external domain/DB.
import assert from "node:assert/strict";
import {readFile,readdir} from "node:fs/promises";
import {createRequire} from "node:module";
const require=createRequire(import.meta.url), {PGlite}=require("@electric-sql/pglite"),{pgcrypto}=require("@electric-sql/pglite/contrib/pgcrypto");
const root=new URL("../../",import.meta.url);
const file=async p=>readFile(new URL(p,root),"utf8");
const db=await PGlite.create({extensions:{pgcrypto}});
const exec=s=>db.exec(s), q=async(s,args=[])=> (await db.query(s,args)).rows;
const users=[1,2,3].map(n=>"00000000-0000-4000-8000-00000000000"+n);
const act=async u=>{await exec("RESET ROLE");await q("select set_config('request.jwt.claim.sub',$1,false)",[u]);await exec("SET ROLE authenticated");};
try{
  await exec(`create role anon nologin;create role authenticated nologin;create role service_role nologin bypassrls;
    create schema auth;create schema extensions;create table auth.users(id uuid primary key);
    create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
    grant usage on schema auth to authenticated;grant execute on function auth.uid() to authenticated;create publication supabase_realtime;`);
  await exec(await file("supabase_setup.sql"));
  const migrations=(await readdir(new URL("supabase/migrations/",root))).filter(x=>x.endsWith(".sql")).sort();
  const first=migrations.findIndex(x=>x.endsWith("_add_wishlist_item_estimated_price.sql"));
  assert.ok(first>0);assert.ok(migrations[first+1]?.endsWith("_validate_wishlist_item_estimated_price.sql"));
  for(const m of migrations.slice(0,first)) await exec(await file("supabase/migrations/"+m));
  for (const [i,u] of users.entries()){await q("insert into auth.users(id) values($1)",[u]);await q("insert into public.wishlist_device_identities(user_id,telegram_id) values($1,$2)",[u,13001+i]);}
  await act(users[0]);const [{room_id,invite_code}]=await q("select * from public.create_wishlist_room()");
  const [{id}]=await q("insert into public.wishlist_items(room_id,text,category_id) values($1,'synthetic','food') returning id",[room_id]);
  await exec("RESET ROLE");
  const acl="select relacl::text,relrowsecurity from pg_class where oid='public.wishlist_items'::regclass";
  const policies="select * from pg_policies where schemaname='public' and tablename='wishlist_items' order by policyname";
  const before=await q(acl), rules=await q(policies);
  for(const m of migrations.slice(first)) await exec(await file("supabase/migrations/"+m));
  assert.deepEqual(await q(acl),before);assert.deepEqual(await q(policies),rules);
  const c="estimated_price_kopecks";
  const read=()=>q("select category_id,"+c+" from public.wishlist_items where id=$1",[id]);
  const edit=(v,base)=>q("update public.wishlist_items set "+c+"=$1 where room_id=$2 and id=$3 and "+c+" is not distinct from $4 returning "+c,[v,room_id,id,base]);
  await act(users[0]);assert.deepEqual(await read(),[{category_id:"food",[c]:null}]);assert.deepEqual(await edit(0,null),[{[c]:0}]);
  await act(users[1]);await q("select * from public.join_wishlist_room($1)",[invite_code]);assert.deepEqual(await edit(999999999,0),[{[c]:999999999}]);
  await act(users[0]);assert.deepEqual(await edit(45,0),[]);assert.deepEqual(await read(),[{category_id:"food",[c]:999999999}]);
  for(const invalid of [-1,1000000000])await assert.rejects(edit(invalid,999999999),{code:"23514"});
  await assert.rejects(edit("1.5",999999999),{code:"22P02"});
  assert.deepEqual(await edit(null,999999999),[{[c]:null}]);
  // CAS is field-specific for independent changes; all changed fields guard one atomic statement.
  await act(users[1]);await q("update public.wishlist_items set planned_for='2028-07-14' where id=$1",[id]);
  await act(users[0]);assert.deepEqual(await edit(13000,null),[{[c]:13000}]);
  await act(users[1]);const missed=await q("update public.wishlist_items set planned_for='2028-08-03',category_id='culture',estimated_price_kopecks=500 where id=$1 and planned_for='2028-07-14' and estimated_price_kopecks is null returning id",[id]);
  assert.deepEqual(missed,[]);
  assert.equal((await q("update public.wishlist_items set planned_for='2028-08-03' where id=$1 and planned_for='2028-07-14' returning id",[id])).length,1);
  assert.deepEqual(await q("select planned_for::text,category_id,estimated_price_kopecks from public.wishlist_items where id=$1",[id]),
    [{planned_for:"2028-08-03",category_id:"food",estimated_price_kopecks:13000}]);
  await act(users[2]);assert.deepEqual(await read(),[]);assert.deepEqual(await edit(500,13000),[]);
  console.log("PostgreSQL "+(await q("show server_version"))[0].server_version+": original bootstrap/migrations + two tracked estimate migrations; unchanged ACL/RLS, legacy/null/zero/max, invalid bounds/type, partner CAS, simultaneous independent date/price, compound-update atomicity, unrelated room all passed.");
} finally {await db.close();}
