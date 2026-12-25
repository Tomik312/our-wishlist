import test from 'node:test';
import assert from 'node:assert/strict';
import {createHmac} from 'node:crypto';
import {verifyMiniAppLaunch,verifyCurrentSupabaseSession} from '../server/verified-miniapp-session.mjs';
import {createMembershipRefresh} from './session-gate-exploration.mjs';

const NOW=1800000000, BOT='123456789', TOKEN=BOT+':StagingSyntheticTokenNeverARealToken', ISSUER='https://staging.invalid/auth/v1';
const U1='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', U2='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const S1='11111111-1111-4111-8111-111111111111', S2='22222222-2222-4222-8222-222222222222';
const CHANNEL='-1001234567890', VERSION='review-fixture-v1', ID=987654321;
const hmac=(key,text)=>createHmac('sha256',key).update(text).digest();
function launch({id=ID,date=NOW,query='query-1',userJson}={}){
 const fields={auth_date:String(date),query_id:query,user:userJson??JSON.stringify({id,first_name:'Synthetic'})};
 const canonical=Object.keys(fields).sort().map(k=>k+'='+fields[k]).join('\n');
 const hash=hmac(hmac('WebAppData',TOKEN),canonical).toString('hex');
 return new URLSearchParams({...fields,hash}).toString();
}
const valid=raw=>verifyMiniAppLaunch(raw,{botToken:TOKEN,botId:BOT,now:NOW});
test('MiniApp HMAC proves explicit numeric user ID and a stable receipt despite query reordering',async()=>{
 const raw=launch(), proof=await valid(raw), reordered=[...new URLSearchParams(raw)].reverse();
 assert.equal(proof.telegramId,ID);assert.equal(proof.authDate,NOW);
 assert.match(proof.receiptDigest,/^[a-f0-9]{64}$/);assert.notEqual(proof.receiptDigest,new URLSearchParams(raw).get('hash'));
 assert.deepEqual(await valid(new URLSearchParams(reordered).toString()),proof);
 assert.deepEqual(Object.keys(proof).sort(),['authDate','receiptDigest','telegramId']);
});
test('invalid, mismatched-bot, expired, malformed and ambiguous launches fail closed',async()=>{
 for(const raw of [launch().replace('query-1','tampered'),launch()+'&query_id=query-1',launch()+'&%68ash='+'a'.repeat(64),
  launch({date:NOW-86401}),launch({date:NOW+31}),launch({id:'123'}),launch({id:0}),launch({id:9007199254740992}),
  launch({userJson:'{"id":123,"id":987654321}'}),launch()+'&x=%GG'])await assert.rejects(valid(raw),{message:'launch denied'});
 await assert.rejects(verifyMiniAppLaunch(launch(),{botToken:TOKEN,botId:'555555555',now:NOW}),{message:'launch denied'});
});
const supa=(claims={},user={})=>({
 getClaims:async token=>({data:{claims:{iss:ISSUER,sub:U1,session_id:S1,aud:'authenticated',role:'authenticated',is_anonymous:true,exp:NOW+1000,...claims}}}),
 getUser:async token=>({data:{user:{id:U1,is_anonymous:true,...user}}})
});
test('Supabase verifies same bearer claims and user; returns only current session tuple',async()=>{
 const trace=[],a=supa(),wrap={getClaims:async t=>{trace.push(t);return a.getClaims(t)},getUser:async t=>{trace.push(t);return a.getUser(t)}};
 const bearer='a.b.c', result=await verifyCurrentSupabaseSession(bearer,{auth:wrap,issuer:ISSUER,now:NOW});
 assert.deepEqual(trace,[bearer,bearer]);assert.deepEqual(result,{uid:U1,sid:S1,expiresAt:NOW+1000});
});
test('Supabase denies wrong issuer/role/session/user, expiry and malformed auth',async()=>{
 for(const auth of [supa({iss:'https://other.invalid/auth/v1'}),supa({role:'service_role'}),supa({session_id:undefined}),supa({exp:NOW}),supa({}, {id:U2}),supa({is_anonymous:false}),{getClaims:async()=>({error:'denied'})}])
  await assert.rejects(verifyCurrentSupabaseSession('a.b.c',{auth,issuer:ISSUER,now:NOW}),{message:'session denied'});
});

// In-memory model of required atomic DB operations; not a DB implementation.
function fixture(){
 let time=NOW, generation=0, status='subscribed', seen=0, pendingResolver;
 let session={uid:U1,sid:S1,expiresAt:NOW+10000};
 const receipts=new Map(), bindings=new Map(), identityByUid=new Map(), active=new Set([S1,S2]), leases=new Map(), revisions=new Map(), revoked=new Set();
 const key=x=>[x.telegramId,x.channelId,x.version].join(':');
 const sessionKey=x=>x.uid+':'+x.sid;
 const revoke=x=>{const sk=sessionKey(x);revoked.add(sk);bindings.delete(sk)};
 const store={
  async begin(x){
   const sk=sessionKey(x), k=key(x), tuple=sk+':'+x.telegramId, prior=receipts.get(x.receiptDigest);
   if(!active.has(x.sid)||revoked.has(sk)||time>=x.deadlineAt)return {state:'denied'};
   if((identityByUid.has(x.uid)&&identityByUid.get(x.uid)!==x.telegramId)||(bindings.has(sk)&&bindings.get(sk)!==x.telegramId)){revoke(x);return {state:'denied'}}
   if(prior&&prior!==tuple)return {state:'denied'};
   if(!prior&&time>x.freshUntil)return {state:'denied'};
   if(!active.has(x.sid)||time>=x.receiptExpiresAt)return {state:'denied'};
   receipts.set(x.receiptDigest,tuple);bindings.set(sk,x.telegramId);identityByUid.set(x.uid,x.telegramId);
   const rev=String(++generation);revisions.set(k,{rev,origin:sk});
   return {state:'ready',revision:rev,priorExpiry:leases.get(k)??null};
  },
  async finish(x){
   const k=key(x),sk=sessionKey(x);
   if(!active.has(x.sid)||revoked.has(sk)||bindings.get(sk)!==x.telegramId||revisions.get(k)?.rev!==x.revision||revisions.get(k)?.origin!==sk||time>=x.receiptExpiresAt||time>=x.deadlineAt)return {state:'denied'};
   if(x.outcome==='not_subscribed'){leases.delete(k);return {state:'not_subscribed'}}
   if(x.outcome==='subscribed'){const expiry=Math.min(x.requestStartedAt+300,x.maxExpiry);leases.set(k,expiry);return {state:'admitted',expiresAt:expiry}}
   const expiry=leases.get(k);
   return expiry>time?{state:'temporary_allowed',expiresAt:expiry}:{state:'unavailable'};
  }
 };
 const refresh=createMembershipRefresh({verifySession:async()=>session,verifyLaunch:raw=>verifyMiniAppLaunch(raw,{botToken:TOKEN,botId:BOT,now:time}),store,
  checkMembership:async args=>{seen++;assert.equal(args.telegramId,ID);assert.equal(args.channelId,CHANNEL);assert.ok(args.signal);assert.equal(args.deadlineAt,time+5);if(status==='hold')return await new Promise(resolve=>{pendingResolver=resolve});if(status==='throw')throw new Error('confidential transport');return status},
  channelId:CHANNEL,version:VERSION,now:()=>time});
 return {run:raw=>refresh({accessToken:'fixture-token',initData:raw??launch()}), advance:s=>{time+=s}, setStatus:s=>{status=s}, setSession:s=>{session=s},active,seen:()=>seen,leases,resolve:v=>pendingResolver(v)};
}
test('new session is bound; reuse same launch is idempotent and rechecks subscription',async()=>{
 const f=fixture();assert.deepEqual(await f.run(),{status:'admitted',expiresAt:NOW+300,degraded:false});
 f.advance(60);assert.deepEqual(await f.run(),{status:'admitted',expiresAt:NOW+360,degraded:false});assert.equal(f.seen(),2);
});
test('same signed launch cannot be replayed into another session or user; independently fresh launch can',async()=>{
 const f=fixture();await f.run();
 f.setSession({uid:U2,sid:S2,expiresAt:NOW+10000});
 assert.deepEqual(await f.run(),{status:'denied'});assert.equal(f.seen(),1);
 assert.equal((await f.run(launch({query:'second-device'}))).status,'admitted');
});
test('stale proof cannot establish a fresh session; existing bound launch may reopen',async()=>{
 const f=fixture();await f.run();f.advance(900);
 assert.equal((await f.run()).status,'admitted');
 f.setSession({uid:U2,sid:S2,expiresAt:NOW+10000});
 assert.deepEqual(await f.run(launch({query:'old-second-device'})),{status:'denied'});
});
test('transient error retains prior positive only until original expiry and never extends it',async()=>{
 const f=fixture();await f.run();f.advance(100);f.setStatus('throw');
 assert.deepEqual(await f.run(),{status:'admitted',expiresAt:NOW+300,degraded:true});
 f.advance(201);assert.deepEqual(await f.run(),{status:'unavailable'});assert.equal(f.leases.size,1); // expired lease is not admission
});
test('negative revokes immediately, even while prior positive would be valid',async()=>{
 const f=fixture();await f.run();f.advance(20);f.setStatus('not_subscribed');
 assert.deepEqual(await f.run(),{status:'not_subscribed'});assert.equal(f.leases.size,0);
 f.setStatus('unavailable');assert.deepEqual(await f.run(),{status:'unavailable'});
});
test('verified identity switch revokes prior session access and refuses membership call',async()=>{
 const f=fixture();await f.run();assert.deepEqual(await f.run(launch({id:ID+1,query:'switch'})),{status:'denied'});
 assert.equal(f.leases.size,1);assert.equal(f.seen(),1);assert.deepEqual(await f.run(),{status:'denied'});
});
test('stale membership response cannot overwrite newer denial',async()=>{
 const f=fixture();f.setStatus('hold');const first=f.run();
 while(f.seen()!==1)await new Promise(r=>setImmediate(r));
 f.setStatus('not_subscribed');assert.deepEqual(await f.run(),{status:'not_subscribed'});
 f.resolve('subscribed');assert.deepEqual(await first,{status:'denied'});assert.equal(f.leases.size,0);
});
test('revoked Supabase session rejects concurrent membership success',async()=>{
 const f=fixture();f.setStatus('hold');const first=f.run();
 while(f.seen()!==1)await new Promise(r=>setImmediate(r));f.active.delete(S1);
 f.resolve('subscribed');assert.deepEqual(await first,{status:'denied'});assert.equal(f.leases.size,0);
});

test('orchestrator rejects an unavailable result inventing or extending a prior lease',async()=>{
 const proof=await valid(launch()), session={uid:U1,sid:S1,expiresAt:NOW+1000};
 for(const [priorExpiry,returnedExpiry] of [[null,NOW+300],[NOW+100,NOW+300],[NOW-1,NOW-1]]){
  const refresh=createMembershipRefresh({verifySession:async()=>session,verifyLaunch:async()=>proof,
   store:{begin:async()=>({state:'ready',revision:'a',priorExpiry}),finish:async()=>({state:'temporary_allowed',expiresAt:returnedExpiry})},
   checkMembership:async()=>{throw Error('private upstream')},channelId:CHANNEL,version:VERSION,now:()=>NOW});
  assert.deepEqual(await refresh(),{status:'denied'});
 }
});
test('unverified or expired auth/launch never touches proof storage or Telegram membership',async()=>{
 let called=0;
 const opts={verifySession:async()=>({uid:U1,sid:S1,expiresAt:NOW-1}),verifyLaunch:async()=>valid(launch()),
  store:{begin:async()=>{called++;}},checkMembership:async()=>{called++;},channelId:CHANNEL,version:VERSION,now:()=>NOW};
 assert.deepEqual(await createMembershipRefresh(opts)(),{status:'denied'});assert.equal(called,0);
});

test('negative check on another verified session revokes account-wide shared lease',async()=>{
 const f=fixture();await f.run();
 f.setSession({uid:U2,sid:S2,expiresAt:NOW+10000});f.setStatus('not_subscribed');
 assert.deepEqual(await f.run(launch({query:'other-fresh'})),{status:'not_subscribed'});assert.equal(f.leases.size,0);
 f.setSession({uid:U1,sid:S1,expiresAt:NOW+10000});f.setStatus('unavailable');
 assert.deepEqual(await f.run(),{status:'unavailable'});
});
test('positive lease cap is measured at request start and attempt expires after five seconds',async()=>{
 const f=fixture();f.setStatus('hold');const first=f.run();
 while(f.seen()!==1)await new Promise(r=>setImmediate(r));f.advance(4);f.resolve('subscribed');
 assert.deepEqual(await first,{status:'admitted',expiresAt:NOW+300,degraded:false});
 f.setStatus('hold');const second=f.run();while(f.seen()!==2)await new Promise(r=>setImmediate(r));f.advance(5);f.resolve('subscribed');
 assert.deepEqual(await second,{status:'denied'});
});
test('positive result preserves a stricter upstream expiry',async()=>{
 const proof=await valid(launch()),session={uid:U1,sid:S1,expiresAt:NOW+1000};
 let stored;
 const refresh=createMembershipRefresh({verifySession:async()=>session,verifyLaunch:async()=>proof,
  store:{begin:async()=>({state:'ready',revision:'a',priorExpiry:null}),finish:async args=>{stored=args.maxExpiry;return {state:'admitted',expiresAt:args.maxExpiry}}},
  checkMembership:async()=>({status:'subscribed',expiresAt:NOW+120}),channelId:CHANNEL,version:VERSION,now:()=>NOW});
 assert.deepEqual(await refresh(),{status:'admitted',expiresAt:NOW+120,degraded:false});assert.equal(stored,NOW+120);
});
