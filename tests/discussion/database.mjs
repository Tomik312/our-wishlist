// Two synthetic members and one outsider, one temporary SQL database. No sockets/DSN/remote secrets.
import {createRequire} from "node:module";
import {readFile,readdir} from "node:fs/promises";
const root=new URL("../../",import.meta.url),require=createRequire(new URL("tests/db/package.json",root));
const {PGlite}=require("@electric-sql/pglite"),{pgcrypto}=require("@electric-sql/pglite/contrib/pgcrypto");
const uuid=n=>"00000000-0000-4000-8000-"+String(n).padStart(12,"0");
export const wishId=uuid(10);
const accounts={A:uuid(1),B:uuid(2),X:uuid(3)};
const methods={
 wish_discussion_page:["p_room","p_item","p_before","p_before_id"],open_wish_discussion:["p_room","p_item"],
 save_wish_comment:["p_room","p_item","p_thread","p_comment","p_body","p_expected_revision"],
 set_wish_reaction:["p_room","p_item","p_thread","p_reaction"]
};
export async function makeDb(){
 const db=await PGlite.create({extensions:{pgcrypto}}),read=f=>readFile(new URL(f,root),"utf8");
 await db.exec("create role anon nologin;create role authenticated nologin;create role service_role nologin bypassrls;create schema auth;create schema extensions;create table auth.users(id uuid primary key);create table auth.sessions(id uuid primary key);create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;grant usage on schema auth to authenticated;grant execute on function auth.uid() to authenticated;create publication supabase_realtime;");
 await db.exec(await read("supabase_setup.sql"));for(const f of (await readdir(new URL("supabase/migrations/",root))).filter(x=>x.endsWith(".sql")).sort())await db.exec(await read("supabase/migrations/"+f));
 await db.exec(await read("docs/candidates/staging-combined/candidate.sql"));
 for(const [i,user] of Object.values(accounts).entries()){await db.query("insert into auth.users values($1)",[user]);await db.query("insert into public.wishlist_device_identities(user_id,telegram_id) values($1,$2)",[user,81+i]);}
 async function as(subject,fn){return db.transaction(async tx=>{await tx.query("select set_config('request.jwt.claim.sub',$1,true)",[accounts[subject]]);await tx.exec("set local role authenticated");return fn(tx);});}
 const {room_id:room,invite_code:invite}=(await as("A",tx=>tx.query("select * from public.create_wishlist_room()"))).rows[0];
 await as("B",tx=>tx.query("select public.join_wishlist_room($1)",[invite]));
 await as("A",tx=>tx.query("insert into public.wishlist_items(id,room_id,text) values($1,$2,$3)",[wishId,room,"Встретить рассвет у воды"]));
 return {close:()=>db.close(),async rpc(subject,name,p){
   if(!Object.hasOwn(methods,name)||!Object.hasOwn(accounts,subject)||p.p_room!=="phone-selected-room"||p.p_item!==wishId)throw Error("unexpected synthetic fixture input");
   const args=methods[name].map(k=>k==="p_room"?room:p[k]??null);
   const r=await as(subject,tx=>tx.query("select public."+name+"("+args.map((_,i)=>"$"+(i+1)).join(",")+") result",args));
   return r.rows[0].result;
 }};
}
