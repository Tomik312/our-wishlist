// OPTIONAL actual-PostgREST staging rehearsal. This script makes real synthetic Auth/DB requests.
// It never runs in CI or browser build. Requires the official @supabase/supabase-js SDK already
// installed in the calling environment, a public STAGING key, and a supervised admin checkpoint.
// No service-role key. No Telegram profile, messages, Edge invocations, email or phone.
import {randomUUID} from "node:crypto";
import {createInterface} from "node:readline/promises";
import assert from "node:assert/strict";
const url="https://sjdypwutolbovmjkmcas.supabase.co", key=process.env.OWL_STAGING_PUBLIC_KEY;
const nonce=randomUUID();
function publicKey(value){
 if(/^sb_publishable_[A-Za-z0-9_-]{20,}$/.test(value??""))return true;
 try{const p=JSON.parse(Buffer.from(value.split(".")[1],"base64url").toString("utf8"));return p.role==="anon"&&p.ref==="sjdypwutolbovmjkmcas";}catch{return false;}
}
if(process.env.OWL_STAGING_PROOF!=="STAGING_ONLY"||!publicKey(key))throw Error("Explicit STAGING_ONLY and a public Staging key required");
if(!process.stdin.isTTY)throw Error("Interactive cleanup checkpoint required");
const {createClient}=await import("@supabase/supabase-js");
const ids=[],clients=[];
const rl=createInterface({input:process.stdin,output:process.stdout});
function fetchStaging(input,init){
 const target=new URL(typeof input==="string"||input instanceof URL?String(input):input.url);
 if(target.origin!==url)throw Error("Blocked non-Staging request");
 return fetch(input,{...init,redirect:"error",signal:init?.signal??AbortSignal.timeout(15000)});
}
function ok(reply,name){
 if(reply.error)throw Error(name+" failed ("+String(reply.error.code??reply.error.status??"unknown")+")");
 return reply.data;
}
async function rpc(client,name,args){return ok(await client.rpc(name,args),name);}
async function enroll(){
 const client=createClient(url,key,{auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false},global:{fetch:fetchStaging}});
 clients.push(client);
 const data=ok(await client.auth.signInAnonymously({options:{data:{owl_rehearsal_nonce:nonce}}}),"anonymous enrollment");
 if(!data.user?.is_anonymous || data.user.user_metadata?.owl_rehearsal_nonce!==nonce || !data.session)throw Error("Synthetic anonymous session unavailable");
 ids.push(data.user.id);console.log("Synthetic auth UUID created:",data.user.id);
 return client;
}
console.log("Staging rehearsal nonce (admin cleanup selector):",nonce);
try{
 const a=await enroll(), b=await enroll(), x=await enroll();
 console.log("Admin checkpoint: attach negative synthetic device identities for exactly these three nonce-matched accounts; see STAGING-RPC.md. No real Telegram identities.");
 if(await rl.question("Type ATTACHED after reviewed admin insertion, otherwise stop: ")!=="ATTACHED")throw Error("User halted before app writes");
 const [{room_id:room,invite_code:invite}]=await rpc(a,"create_wishlist_room",{});assert.ok(room&&invite);
 assert.equal(await rpc(b,"join_wishlist_room",{p_invite_code:invite}),room);
 const id=randomUUID(),entry=randomUUID(),comment=randomUUID();
 const cols="id,room_id,text,description,url,done,priority,category_id,planned_for,estimated_price_kopecks,content_revision,completed_at";
 const row=ok(await a.from("wishlist_items").insert({id,room_id:room,text:"SYNTHETIC_OWL_RPC",done:false}).select(cols).single(),"wish insert");
 const initialRevision=row.content_revision;assert.ok(initialRevision);assert.equal(row.completed_at,null);
 const {thread}=await rpc(a,"open_wish_discussion",{p_room:room,p_item:id});assert.ok(thread);
 const args={p_room:room,p_item:id,p_thread:thread,p_comment:comment,p_body:"Synthetic discussion",p_expected_revision:0};
 assert.equal(await rpc(a,"save_wish_comment",args),"saved");assert.equal(await rpc(a,"save_wish_comment",args),"saved");
 const page=await rpc(b,"wish_discussion_page",{p_room:room,p_item:id});assert.equal(page.comments.length,1);assert.equal(page.comments[0].mine,false);assert.deepEqual(Object.keys(page.comments[0]).sort(),["body","created_at","id","mine","revision"]);
 const reaction={p_room:room,p_item:id,p_thread:thread,p_reaction:"heart"};
 assert.equal(await rpc(b,"set_wish_reaction",reaction),"saved");
 assert.equal(await rpc(b,"set_wish_reaction",{...reaction,p_reaction:null}),"removed");
 const updated=ok(await b.from("wishlist_items").update({done:true,text:"SYNTHETIC_OWL_RPC_EDIT"}).eq("id",id).eq("room_id",room).eq("content_revision",initialRevision).select(cols).single(),"conditional completion and edit");
 assert.notEqual(updated.content_revision,initialRevision);assert.ok(updated.completed_at);
 const noRows=ok(await a.from("wishlist_items").update({text:"SYNTHETIC_OWL_STALE"}).eq("id",id).eq("room_id",room).eq("content_revision",initialRevision).select("id"),"stale conditional update");assert.equal(noRows.length,0);
 const {id:_id,room_id:_room,completed_at:stamp,content_revision:rev,...expected}=updated;
 assert.equal(await rpc(a,"move_wish_to_trash",{p_room:room,p_item:id,p_entry:entry,p_expected:{...expected,content_revision:rev}}),"moved");
 assert.equal(await rpc(b,"restore_trashed_wish",{p_room:room,p_entry:entry}),"restored");
 const restored=ok(await a.from("wishlist_items").select("completed_at,content_revision").eq("id",id).eq("room_id",room).single(),"restored wish");assert.equal(restored.completed_at,stamp);assert.notEqual(restored.content_revision,rev);
 assert.equal((await rpc(b,"wish_discussion_page",{p_room:room,p_item:id})).comments.length,1);
 assert.equal(await rpc(x,"wish_discussion_page",{p_room:room,p_item:id}),null);
 assert.equal(await rpc(x,"save_wish_comment",args),"unavailable");
 console.log("PostgREST synthetic assertions passed.");
}catch(e){console.error("Synthetic rehearsal stopped. Verify/clean nonce-matched accounts only.");process.exitCode=1;}
finally{
 for(const client of clients){try{await client.auth.signOut({scope:"local"});}catch{}}
 console.log("Cleanup required via admin checkpoint; exact nonce:",nonce,"known synthetic IDs:",ids.join(","));
 await rl.question("After verified nonce-only cleanup, press Enter to finish: ");rl.close();
}
