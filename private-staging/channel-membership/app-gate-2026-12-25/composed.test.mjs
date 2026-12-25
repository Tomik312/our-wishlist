// Cross-module fixture; no real credentials, fetch calls, database, or room data.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { verifyMiniAppLaunch, verifyCurrentSupabaseSession } from './identity/server/verified-miniapp-session.mjs';
import { createStagingLeaseRefresher } from './transport/lease-refresh.mjs';
import { createGate, toGateReply } from './ui/gate.mjs';
import { createStrictSnapshotSync, createFixtureRead } from './sync/strict-sync.mjs';
const uid = n => `00000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
function fixture() {
  let stamp=Date.now(), memberStatus='member', lookups=0, protectedReads=0, reservationCounter=10;
  const channelId=-1000000031200;
  const people={first:{sessionId:uid(1),actorKey:uid(4),bindingVersion:1,telegramId:123001},
    second:{sessionId:uid(2),actorKey:uid(4),bindingVersion:1,telegramId:123001},
    outsider:{sessionId:uid(3),actorKey:uid(5),bindingVersion:1,telegramId:123002}};
  const leases=new Map(), tickets=new Map(), receipts=new Map();
  const botId='123456789', botToken=botId+':invalid_offline_fixture_only', issuer='https://staging.invalid/auth/v1';
  const hmac=(key,v)=>createHmac('sha256',key).update(v).digest();
  const launch=(name,p)=>{const fields={auth_date:String(Math.floor(stamp/1000)),query_id:'fixture-'+name,user:JSON.stringify({id:p.telegramId})};
    const check=Object.entries(fields).sort(([a],[b])=>a.localeCompare(b)).map(([k,v])=>k+'='+v).join('\n');
    return new URLSearchParams({...fields,hash:hmac(hmac('WebAppData',botToken),check).toString('hex')}).toString();};
  async function verifiedIdentity(credential){
    const p=people[credential];if(!p)return null;
    const t=Math.floor(stamp/1000), auth={getClaims:async()=>({data:{claims:{iss:issuer,aud:'authenticated',role:'authenticated',is_anonymous:true,sub:p.sessionId,session_id:p.sessionId,exp:t+3600}}}),getUser:async()=>({data:{user:{id:p.sessionId,is_anonymous:true}}})};
    const session=await verifyCurrentSupabaseSession('synthetic.fixture.bearer',{auth,issuer,now:t});
    const proof=await verifyMiniAppLaunch(launch(credential,p),{botToken,botId,now:t});
    if(session.uid!==p.sessionId||session.sid!==p.sessionId||proof.telegramId!==p.telegramId)return null;
    const old=receipts.get(proof.receiptDigest);if(old&&old!==p.sessionId)return null;receipts.set(proof.receiptDigest,p.sessionId);
    return {...p,expiresAt:session.expiresAt*1000};
  }
  const now=()=>stamp; const timeouts=new Map(); let timerId=0;
  const setTimer=(f,delay)=>{const id=++timerId;timeouts.set(id,{f,at:stamp+delay});return id;};
  const clearTimer=id=>timeouts.delete(id);
  const scopeCurrent=s=>Object.values(people).some(p=>p.sessionId===s.sessionId&&p.actorKey===s.actorKey&&p.bindingVersion===s.bindingVersion)&&s.generation===1&&s.channelId===channelId;
  const refresh=createStagingLeaseRefresher({mode:'required',channelId,generation:1,token:'123456789:invalid_offline_fixture_only'}, {
    now,resolveAuthenticatedIdentity:verifiedIdentity,
    reserve:async (scope,ttl)=>{if(!scopeCurrent(scope)||tickets.has(scope.actorKey))return null;
      const x={id:uid(++reservationCounter),startedAtMs:stamp,deadlineAtMs:stamp+ttl};tickets.set(scope.actorKey,x);return x;},
    fetcher:async (_url,opts)=>{lookups++;const {user_id}=JSON.parse(opts.body);
      if(memberStatus==='unavailable')return {status:503};
      return {status:200,json:async()=>({ok:true,result:{status:memberStatus,user:{id:user_id,is_bot:false}}})};},
    complete:async(scope,t,o)=>{if(!scopeCurrent(scope)||tickets.get(scope.actorKey)?.id!==t.id)return {applied:false,leaseUntilMs:null};
      tickets.delete(scope.actorKey);
      if(o.status==='member')leases.set(scope.actorKey,Math.min(t.startedAtMs+scope.freshnessMs,o.upstreamExpiryMs??Infinity));
      else if(o.status==='not_member')leases.delete(scope.actorKey);
      const old=leases.get(scope.actorKey);return {applied:true,leaseUntilMs:old>stamp?old:null};}
  });
  const read=createFixtureRead({verifySession:async credential=>{const p=await verifiedIdentity(credential);return p?{...p,subject:p.actorKey,telegramId:String(p.telegramId)}:null;},
    now,maxAgeMs:300000,readAuthorizedFixture:async ({verified,room})=>{
      // Synthetic atomic adapter: session binding, lease and room membership.
      const binding=Object.values(people).find(p=>p.sessionId===verified?.sessionId);
      if(!binding || binding.actorKey!==verified.subject || String(binding.telegramId)!==verified.telegramId ||
        room!=='fixture-room' || binding.actorKey!==uid(4) || (leases.get(binding.actorKey)??0)<=stamp ||
        !scopeCurrent({...binding,channelId,generation:1})) return null;
      protectedReads++;
      return {snapshot:{items:[{id:'fixture-wish'}]},validUntil:leases.get(binding.actorKey)};
    }});
  function client(credential,room='fixture-room') {
    let rendered=null, ui='initial', mounted=0, pending=Promise.resolve();
    const sync=createStrictSnapshotSync({now,setTimer,clearTimer,maxAgeMs:300000,
      fetchSnapshot:async()=>read({credential,room}),publish:r=>{rendered=r.snapshot;if(r.kind==='denied')gate.invalidate('unavailable');}});
    const gate=createGate({now,schedule:setTimer,cancel:clearTimer,
      check:async ({principal})=>toGateReply({principal,body:await refresh(credential),serverTimeMs:stamp,uncertaintyMs:0}),
      clear:()=>{rendered=null;sync.stop();},mount:()=>{mounted++;pending=sync.start(credential);},show:r=>{ui=r.status;}});
    return {get rendered(){return rendered},get ui(){return ui},get mounted(){return mounted},gate,sync,
      start:async()=>{await gate.start({principal:credential,invite:'FIXTURECODE'});await pending;}};
  }
  return {client,refresh,read,leases,people,get lookups(){return lookups},get protectedReads(){return protectedReads},setStatus:s=>memberStatus=s,setTime:n=>stamp+=n,stamp:now};
}

test('composed: subscribed actor reaches its own fixture, outsider and unbound cannot get it',async()=>{
  const f=fixture(), a=f.client('first'); assert.equal(f.protectedReads,0); await a.start();
  assert.equal(a.ui,'member');assert.equal(a.mounted,1);assert.deepEqual(a.rendered,{items:[{id:'fixture-wish'}]});
  const c=f.client('outsider');await c.start();assert.equal(c.rendered,null);
  const d=f.client('unknown');await d.start();assert.equal(d.mounted,0);assert.equal(d.rendered,null);
  assert.equal(f.protectedReads,1);
});
test('composed: explicit negative revokes across same account sessions; no data on next sync',async()=>{
  const f=fixture(),a=f.client('first'),b=f.client('second');await a.start();await b.start();assert.ok(b.rendered);
  f.setStatus('left');await a.gate.recheck();assert.equal(a.ui,'not_member');assert.equal(a.rendered,null);
  const before=f.protectedReads;await b.sync.refresh();assert.equal(b.rendered,null);assert.equal(f.protectedReads,before);
});
test('composed: Telegram unavailable does not extend lease; snapshot never recontacts Telegram; expiry closes UI',async()=>{
  const f=fixture(),a=f.client('first');await a.start();let until=f.leases.get(uid(4));f.setTime(1000);f.setStatus('unavailable');
  assert.deepEqual(await f.refresh('second'),{status:'unavailable'});assert.equal(f.leases.get(uid(4)),until);
  const count=f.lookups;await a.sync.refresh();assert.equal(f.lookups,count);assert.ok(a.rendered);
  f.setTime(until-f.stamp());a.gate.tick();assert.equal(a.rendered,null);assert.equal(a.ui,'expired');
  assert.equal((await f.read({credential:'first',room:'fixture-room'})).kind,'denied');
});
