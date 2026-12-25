import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {createPilotHandler} from './src/server/channel-pilot.mjs';
const origin='https://ourwishlist-private-staging.vercel.app',stage='https://sjdypwutolbovmjkmcas.supabase.co',secret='123456:'+'X'.repeat(35),token='aaa.bbb.ccc',clientId='123456';
const cfg={appOrigin:origin,stageUrl:stage,platform:true,token:secret,clientId,serviceKey:'sb_secret_'+'S'.repeat(25)};
const date=Math.floor(Date.now()/1000), ticket='12345678-0000-4000-8000-012345678901', channel=-1001234567890;
const hash=x=>createHash('sha256').update(x).digest('hex');
const request=(op,body,cookie,overrides={})=>new Request(origin+'/api/channel-pilot/'+op,{method:'POST',headers:{origin,'sec-fetch-site':'same-origin','x-owl-request':'1','content-type':'application/json',...(cookie?{cookie}:{})},body:JSON.stringify(body),...overrides});
function fixture(options={}){
 let challenge, consumed=false, claim=false;
 const evidence=[];
 const ready=async (c)=>{evidence.push('ready');assert.equal(c.expectedBot,'testwishlistbot');assert.equal(c.channel,'@dsad865');return {status:'ready',channelId:channel}};
 const rpc=async(op,p)=>{
  evidence.push(op);
  if(op==='begin'){challenge=p;return ticket;}
  if(op==='consume'){if(consumed||p.p_ticket!==ticket||p.p_slot!==challenge.p_slot||p.p_binder_sha256!==challenge.p_binder_sha256||p.p_channel!==channel)return null;consumed=true;return {nonceHash:challenge.p_nonce_sha256,issuedAt:date,expiresAt:date+180,channel:String(channel)}}
  if(op==='claim'){assert.ok(consumed);assert.match(p.p_subject_tag,/^[a-f0-9]{64}$/);assert.notEqual(p.p_subject_tag,String(12345678));claim=true;return options.claim!==false;}
 };
 const verify=async(t,c,chall)=>{evidence.push('verify');assert.equal(t,token);assert.equal(c,clientId);assert.equal(hash(chall.nonce),challenge.p_nonce_sha256);if(options.badProof)throw Error('sensitive error');return {telegramUserId:12345678,subjectDigest:'a'.repeat(64),expiresAt:date+175}};
 const observe=(c)=>async id=>{evidence.push('observe');assert.ok(claim);assert.equal(id,12345678);assert.equal(c.channelId,channel);return {status:options.member??'member',...(options.expired?{upstreamExpiryMs:Date.now()-1}:{})}};
 const handler=createPilotHandler(cfg,{rpc,now:()=>date,readiness:ready,verify,observe,log:()=>{}});
 return {handler,evidence};
}
async function begin(f,slot='subscribed'){
 const r=await f.handler(request('begin',{slot}));assert.equal(r.status,200);return {b:await r.json(),cookie:r.headers.get('set-cookie').split(';')[0],slot};
}
function complete(f,a,changes={}){return f.handler(request('complete',{slot:a.slot,challengeId:a.b.challengeId,nonce:a.b.nonce,token,...changes},a.cookie));}
test('signed member receives only synthetic canary; no IDs or secrets',async()=>{
 const f=fixture(),a=await begin(f),r=await complete(f,a);assert.equal(r.status,200);assert.deepEqual(await r.json(),{status:'member',canary:'OWL-STAGING-ONLY'});assert.match(r.headers.get('set-cookie'),/Max-Age=0/);assert.deepEqual(f.evidence,['ready','begin','consume','verify','claim','ready','observe']);
 const again=await complete(f,a);assert.equal(again.status,403);assert.equal((await again.json()).status,'challenge_denied');
});
test('not_member and Telegram uncertainty do not receive canary',async()=>{
 for(const member of ['not_member','unavailable']){const f=fixture({member}),a=await begin(f,'unsubscribed'),r=await complete(f,a);assert.deepEqual(await r.json(),{status:member==='not_member'?'not_member':'membership_unavailable'});}
});
test('tampered nonce, malformed identity, wrong slot or expired upstream stop safely',async()=>{
 const f=fixture(),a=await begin(f);assert.equal((await (await complete(f,a,{nonce:'c'.repeat(64)})).json()).status,'challenge_denied');assert.ok(!f.evidence.includes('verify'));
 const g=fixture({badProof:true}),b=await begin(g);assert.equal((await (await complete(g,b)).json()).status,'identity_denied');assert.ok(!g.evidence.includes('observe'));
 const h=fixture({claim:false}),c=await begin(h);assert.equal((await (await complete(h,c)).json()).status,'slot_denied');assert.ok(!h.evidence.includes('observe'));
 const k=fixture({expired:true}),d=await begin(k);assert.equal((await (await complete(k,d)).json()).status,'membership_unavailable');
});
test('no client-supplied ID, no origin bypass, no cookie, no configuration bypass',async()=>{
 const f=fixture();assert.equal((await f.handler(request('begin',{slot:'subscribed',id:123}))).status,403);
 assert.equal((await f.handler(request('begin',{slot:'subscribed'},null,{headers:{}}))).status,403);
 assert.equal((await f.handler(request('complete',{slot:'subscribed',challengeId:ticket,nonce:'c'.repeat(64),token}))).status,403);
 assert.deepEqual(f.evidence,[]);
 const h=createPilotHandler({...cfg,platform:false},{rpc:()=>{throw Error('called')},log:()=>{}});assert.equal((await h(request('begin',{slot:'subscribed'}))).status,503);
});
test('arbitrary path and client input never become runtime log text',async()=>{
 const log=[];const h=createPilotHandler(cfg,{rpc:()=>{throw Error('called')},log:v=>log.push(v)});
 await h(new Request(origin+'/api/channel-pilot/UNTRUSTED_PATH'));
 assert.deepEqual(log,[{op:'invalid',slot:undefined,status:'request_host'}]);
});
test('identity failure emits only fixed reason, not injected raw error/claims',async()=>{
 const f=fixture({badProof:true}),a=await begin(f),r=await complete(f,a);
 assert.deepEqual(await r.json(),{status:'identity_denied',reason:'internal_error'});
 assert.ok(!f.evidence.includes('observe'));
});
