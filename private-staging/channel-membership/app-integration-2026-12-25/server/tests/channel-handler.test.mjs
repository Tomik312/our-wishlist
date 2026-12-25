import test from 'node:test';
import assert from 'node:assert/strict';
import {createHmac} from 'node:crypto';
import {createStrictAppChannelHandler,strictAppConfigFromEnv} from '../server/strict-app/channel-handler.mjs';
const origin='https://ourwishlist-private-staging.vercel.app',stage='https://sjdypwutolbovmjkmcas.supabase.co';
const project='prj_zE4w3PyeooyHupF81bMqxqhCf7Gl';
const user=312009, channel=-1000000031200;
const uid='00000000-0000-4000-8000-000000000001',sid='00000000-0000-4000-8000-000000000002',
  actor='00000000-0000-4000-8000-000000000003',ticketId='00000000-0000-4000-8000-000000000004';
const token='123456789:invalid_offline_fixture_only', service='sb_secret_offline_fixture_only', publishable='sb_publishable_n4czaxsHrWAVu33xQ5bYdw_X8KwcwHF';
const json=x=>new Response(JSON.stringify(x),{status:200,headers:{'content-type':'application/json'}});
const clock=Date.now();
const env={
 VERCEL_PROJECT_ID:project,OWL_STAGE_PROTECTION_VERIFIED:'1',OWL_STAGING_TEST_BOT_TOKEN:token,
 OWL_PROOF_CLIENT_ID:'123456789',OWL_STAGING_SERVICE_KEY:service,OWL_STAGING_PUBLISHABLE_KEY:publishable,
 OWL_STRICT_STAGE_MODE:'required',OWL_STRICT_STAGE_CHANNEL_ID:String(channel),OWL_STRICT_STAGE_GENERATION:'2',
 OWL_STRICT_STAGE_FRESHNESS_MS:'300000'
};
const signed=(fields={})=>{
 const f={auth_date:String(Math.floor(clock/1000)),user:JSON.stringify({id:user}),...fields};
 const key=createHmac('sha256','WebAppData').update(token).digest();
 const hash=createHmac('sha256',key).update(Object.entries(f).sort(([a],[b])=>a<b?-1:1).map(([k,v])=>k+'='+v).join('\n')).digest('hex');
 return new URLSearchParams({...f,hash}).toString();
};
const jwt=(changes={})=>[Buffer.from(JSON.stringify({alg:'HS256'})).toString('base64url'),
 Buffer.from(JSON.stringify({iss:stage+'/auth/v1',aud:'authenticated',role:'authenticated',is_anonymous:true,
  sub:uid,session_id:sid,exp:Math.floor(clock/1000)+3600,...changes})).toString('base64url'),'offlineFixtureSignature'].join('.');
const makeRequest=(body={action:'channel_check',initData:signed()}, extra={})=>new Request(extra.url??origin+'/api/strict-app/channel',{
 method:extra.method??'POST',headers:{origin,authorization:'Bearer '+(extra.bearer??jwt()),'content-type':'application/json',...extra.headers},
 ...((extra.method??'POST')==='POST'?{body:typeof body==='string'?body:JSON.stringify(body)}:{})
});
function fixture({envOverride={},memberStatus='member',http=200,bound=true,userResponse={id:uid,is_anonymous:true},
 authStatus=200,beforeStatus,statusAfter,finishApplied=true,dbMode='required',bindOverride={},reserve=true,expectedGeneration=2}={}){
 const calls=[];
 let state=beforeStatus??{status:'unavailable'},statusCalls=0;
 const f=async (url,opts)=>{
  calls.push({url,opts});
  if(url===stage+'/auth/v1/user')return authStatus===200?json(userResponse):new Response('{}',{status:authStatus});
  if(url.startsWith(stage+'/rest/v1/rpc/')){
   const name=url.split('/').at(-1), body=JSON.parse(opts.body);
   if(name==='owl_app_gate_bind')return json(bound&&dbMode==='required'?{sessionId:sid,actorKey:actor,bindingVersion:1,telegramId:user,...bindOverride}:null);
   if(name==='owl_app_gate_reserve')return json(reserve&&body.p_generation===expectedGeneration&&dbMode==='required'?{id:ticketId,startedAtMs:clock,deadlineAtMs:clock+5000}:null);
   if(name==='owl_app_gate_finish'){
    if(finishApplied&&body.p_outcome==='member')state={status:'member',expiresAtMs:Math.min(clock+300000,body.p_upstream_expiry_ms??Infinity)};
    else if(finishApplied&&body.p_outcome==='not_member')state={status:'not_member'};
    return json({applied:finishApplied,leaseUntilMs:state.expiresAtMs??null});
   }
   if(name==='owl_app_gate_status'){statusCalls++;if(body.p_generation!==expectedGeneration||body.p_channel_id!==channel||body.p_freshness_ms!==300000||dbMode!=='required')return json({status:'unavailable'});return json(statusCalls===1?state:statusAfter??state);}
  }
  if(url==='https://api.telegram.org/bot'+token+'/getChatMember')return http===200?json({ok:true,result:{status:memberStatus,user:{id:user,is_bot:false}}}):new Response('{}',{status:http});
  throw Error('unexpected network in test fixture');
 };
 const handler=createStrictAppChannelHandler(strictAppConfigFromEnv({...env,...envOverride}),{fetcher:f,now:()=>clock});
 const run=async(body,extra)=>{const response=await handler(makeRequest(body,extra));return {response,result:await response.json()}};
 return {calls,run};
}
const pathList=f=>f.calls.map(c=>c.url.includes('/bot')?'getChatMember':c.url.split('/').at(-1));

test('valid signed launch, current Supabase bearer, exact bind/reserve/lookup/finish/status sequence; only coarse outward result',async()=>{
 const f=fixture(), {response,result}=await f.run();
 assert.equal(response.status,200);
 assert.equal(response.headers.get('cache-control'),'private, no-store, max-age=0');
 assert.deepEqual(result,{status:'member',expiresAtMs:clock+300000,serverTimeMs:clock});
 assert.deepEqual(pathList(f),['user','owl_app_gate_status','owl_app_gate_bind','owl_app_gate_reserve','getChatMember','owl_app_gate_finish','owl_app_gate_status']);
 const [auth,statusCall,bind,reserveCall,lookup,finish]=f.calls;
 assert.deepEqual(JSON.parse(statusCall.opts.body),{p_uid:uid,p_session_id:sid,p_channel_id:channel,p_generation:2,p_freshness_ms:300000});
 assert.equal(auth.opts.headers.apikey,publishable);
 assert.equal(auth.opts.headers.authorization,'Bearer '+jwt());
 assert.equal(bind.opts.headers.apikey,service);
 assert.equal(bind.opts.headers.authorization,undefined);
 assert.deepEqual(JSON.parse(bind.opts.body),{p_uid:uid,p_session_id:sid,p_telegram_id:user,p_receipt_digest:JSON.parse(bind.opts.body).p_receipt_digest,p_auth_date:Math.floor(clock/1000)});
 assert.match(JSON.parse(bind.opts.body).p_receipt_digest,/^[a-f0-9]{64}$/);
 assert.deepEqual(JSON.parse(reserveCall.opts.body),{p_session_id:sid,p_actor_key:actor,p_binding_version:1,p_channel_id:channel,p_generation:2,p_freshness_ms:300000,p_timeout_ms:5000});
 assert.deepEqual(JSON.parse(lookup.opts.body),{chat_id:channel,user_id:user});
 assert.deepEqual(JSON.parse(finish.opts.body),{p_session_id:sid,p_actor_key:actor,p_binding_version:1,p_channel_id:channel,p_generation:2,p_freshness_ms:300000,
 p_ticket_id:ticketId,p_started_at_ms:clock,p_deadline_at_ms:clock+5000,p_outcome:'member',p_upstream_expiry_ms:(Math.floor(clock/1000)+3600)*1000});
});

test('missing protection, mode/config mismatch, invalid origin/host, oversized and extra raw fields never reach auth or SQL',async()=>{
 for(const envOverride of [{OWL_STAGE_PROTECTION_VERIFIED:'0'},{VERCEL_PROJECT_ID:'other'},{OWL_STAGING_PUBLISHABLE_KEY:''},{OWL_STRICT_STAGE_CHANNEL_ID:'@fixture'}]){
   const f=fixture({envOverride});assert.equal((await f.run()).result.status,'unavailable');assert.deepEqual(f.calls,[]);
 }
 for (const [body,extra] of [
  [undefined,{url:'https://other.invalid/api/strict-app/channel'}],
  [undefined,{headers:{origin:'https://other.invalid'}}],
  [undefined,{headers:{'sec-fetch-site':'cross-site'}}],
  [undefined,{headers:{authorization:''}}],
  [{action:'channel_check',initData:signed(),telegramId:user},{}],
  ['x'.repeat(25000),{}],
  [undefined,{method:'GET'}]
 ]) {
  const f=fixture();assert.equal((await f.run(body,extra)).result.status,'unavailable');assert.deepEqual(f.calls,[]);
 }
});

test('all legacy actions closed, even with valid proof; no service-role data/outbound calls',async()=>{
 for(const action of ['register','profiles','set_active_room','support','notify','room','other']){
  const f=fixture();assert.equal((await f.run({action,initData:signed()})).response.status,403);assert.deepEqual(f.calls,[]);
 }
});

test('unverified bearer, expired/mismatched issuer or user, and invalid launch never bind',async()=>{
 const f=fixture({authStatus:401});assert.equal((await f.run()).result.status,'unavailable');assert.deepEqual(pathList(f),['user']);
 for(const changes of [{iss:'https://other.invalid/auth/v1'},{session_id:'not-uuid'},{exp:1},{role:'service_role'},{is_anonymous:false}]){
  const f=fixture();assert.equal((await f.run(undefined,{bearer:jwt(changes)})).result.status,'unavailable');assert.deepEqual(pathList(f),['user']);
 }
 const wrong=fixture({userResponse:{id:sid,is_anonymous:true}});
 assert.equal((await wrong.run()).result.status,'unavailable');assert.deepEqual(pathList(wrong),['user']);
 const tampered=fixture();
 assert.equal((await tampered.run({action:'channel_check',initData:signed()+'x'})).result.status,'unavailable');
 assert.deepEqual(pathList(tampered),['user']);
});

test('default locked mode, mismatched and stale policy deny; no legacy disabled permission',async()=>{
 const f=fixture({envOverride:{OWL_STRICT_STAGE_MODE:undefined},dbMode:'locked'});
 assert.deepEqual((await f.run()).result,{status:'unavailable',serverTimeMs:clock});
 assert.deepEqual(pathList(f),[]);
 const mismatch=fixture({dbMode:'locked'});
 assert.equal((await mismatch.run()).result.status,'unavailable');
 assert.equal(pathList(mismatch).includes('getChatMember'),false);
 const other=fixture({envOverride:{OWL_STRICT_STAGE_MODE:'off'}});
 assert.equal((await other.run()).result.status,'unavailable');assert.deepEqual(pathList(other),[]);
});
test('unbound or mismatched identity never reaches Telegram; lost CAS/revocation and transient fail closed',async()=>{
 for(const opts of [{bound:false},{bindOverride:{telegramId:user+1}},{bindOverride:{sessionId:uid}}]){
  const f=fixture(opts);assert.equal((await f.run()).result.status,'unavailable');assert.deepEqual(pathList(f),['user','owl_app_gate_status','owl_app_gate_bind']);
 }
 const reserved=fixture({reserve:false});assert.equal((await reserved.run()).result.status,'unavailable');
 assert.equal(pathList(reserved).includes('getChatMember'),false);
 for(const opts of [{finishApplied:false},{http:429},{http:503},{statusAfter:{status:'not_member'}}]){
  const f=fixture(opts);assert.equal((await f.run()).result.status,'unavailable');
  assert.equal(pathList(f).filter(x=>x==='getChatMember').length,1);
 }
});

test('explicit negative is returned only after current CAS/status; status route checks binding but never queries bot or writes lease',async()=>{
 const f=fixture({memberStatus:'left'});
 assert.deepEqual((await f.run()).result,{status:'not_member',serverTimeMs:clock});
 const statusOnly=fixture({statusAfter:{status:'member',expiresAtMs:clock+1000}});
 assert.deepEqual((await statusOnly.run({action:'channel_status',initData:signed()})).result,{status:'member',expiresAtMs:clock+1000,serverTimeMs:clock});
 assert.deepEqual(pathList(statusOnly),['user','owl_app_gate_status','owl_app_gate_bind','owl_app_gate_status']);
});

test('trusted proof and JWT expiry bound the written lease and status response',async()=>{
 const exp=Math.floor(clock/1000)+30,f=fixture();
 assert.deepEqual((await f.run(undefined,{bearer:jwt({exp})})).result,
  {status:'member',expiresAtMs:exp*1000,serverTimeMs:clock});
 assert.equal(JSON.parse(f.calls.find(x=>x.url.endsWith('owl_app_gate_finish')).opts.body).p_upstream_expiry_ms,exp*1000);
 const old=fixture();
 assert.equal((await old.run({action:'channel_check',initData:signed({auth_date:String(Math.floor(clock/1000)-86400)})})).result.status,'unavailable');
 assert.deepEqual(pathList(old),['user']);
 const statusOnly=fixture({statusAfter:{status:'member',expiresAtMs:clock+300000}});
 assert.deepEqual((await statusOnly.run({action:'channel_status',initData:signed()},{bearer:jwt({exp})})).result,
  {status:'member',expiresAtMs:exp*1000,serverTimeMs:clock});
});

test('unexpected authoritative data never leaks into public response and cannot report member',async()=>{
 const f=fixture({statusAfter:{status:'member',expiresAtMs:clock+300000,id:user,private:'synthetic'}});
 assert.deepEqual((await f.run()).result,{status:'unavailable',serverTimeMs:clock});
 const statusOnly=fixture({statusAfter:{status:'member',expiresAtMs:clock+300001}});
 assert.deepEqual((await statusOnly.run({action:'channel_status',initData:signed()})).result,{status:'unavailable',serverTimeMs:clock});
});

test('transient and reserve cooldown retain only a previously confirmed current lease, capped to original and proof',async()=>{
 const prior={status:'member',expiresAtMs:clock+60000},earlier={status:'member',expiresAtMs:clock+10000};
 for(const options of [{http:429},{http:503},{reserve:false}]){
   const f=fixture({...options,beforeStatus:prior,statusAfter:prior});
   assert.deepEqual((await f.run()).result,{...prior,serverTimeMs:clock});
   assert.equal(pathList(f).at(-1),'owl_app_gate_status');
   assert.equal(pathList(f).filter(x=>x==='getChatMember').length,options.reserve===false?0:1);
 }
 const f=fixture({http:429,beforeStatus:prior,statusAfter:earlier});
 assert.deepEqual((await f.run()).result,{...earlier,serverTimeMs:clock});
 const exp=Math.floor(clock/1000)+5,g=fixture({reserve:false,beforeStatus:prior,statusAfter:prior});
 assert.deepEqual((await g.run(undefined,{bearer:jwt({exp})})).result,{status:'member',expiresAtMs:exp*1000,serverTimeMs:clock});
});

test('never fallback from initial unknown/expired, later deadline, revoked, malformed, different binding or stale generation',async()=>{
 const before={status:'member',expiresAtMs:clock+10000};
 for(const options of [
  {beforeStatus:{status:'unavailable'},statusAfter:before},
  {beforeStatus:{status:'member',expiresAtMs:clock},statusAfter:before},
  {beforeStatus:before,statusAfter:{status:'member',expiresAtMs:clock+10001}},
  {beforeStatus:before,statusAfter:{status:'not_member'}},
  {beforeStatus:before,statusAfter:{status:'unavailable'}},
  {beforeStatus:before,statusAfter:{...before,private:'synthetic'}},
  {beforeStatus:before,statusAfter:before,bindOverride:{telegramId:user+1}},
  {beforeStatus:before,statusAfter:before,bound:false},
  {beforeStatus:before,statusAfter:before,expectedGeneration:3,reserve:false}
 ]){
  const f=fixture({http:429,...options});assert.deepEqual((await f.run()).result,{status:'unavailable',serverTimeMs:clock});
 }
});

test('explicit verified negative never masks behind prior positive, even if its CAS is lost',async()=>{
 const before={status:'member',expiresAtMs:clock+10000};
 const f=fixture({beforeStatus:before,memberStatus:'left',finishApplied:false,statusAfter:before});
 assert.deepEqual((await f.run()).result,{status:'unavailable',serverTimeMs:clock});
 const currentNegative=fixture({beforeStatus:before,memberStatus:'left'});
 assert.deepEqual((await currentNegative.run()).result,{status:'not_member',serverTimeMs:clock});
});
