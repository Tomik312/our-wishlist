import test from 'node:test';
import assert from 'node:assert/strict';
import { createStagingLeaseRefresher } from '../../server/strict-app/lease-refresh.mjs';

const user = 312005, channelId = -1000000031200;
const sessionId = '00000000-0000-4000-8000-000000000001';
const actorKey = '00000000-0000-4000-8000-000000000002';
const ticketId = '00000000-0000-4000-8000-000000000003';
const config = {mode:'required', channelId, generation:1, freshnessMs:30_000, token:'123456789:invalid_offline_fixture_only'};
const credentials = Symbol('opaque session credential');
const bound = {sessionId,actorKey,bindingVersion:1,telegramId:user};
const unavailable = {status:'unavailable'};
const member = {status:'member',user:{id:user,is_bot:false}};
function fixture({policy={}, observation=member, httpStatus=200, identity=bound, reserve=true, commit=true}={}) {
  const calls = [];
  let stamp = Date.now(), active, lease = null, version = 1, generation = 1;
  const deps = {
    now:()=>stamp,
    resolveAuthenticatedIdentity:async cred=>{
      calls.push(['identity']);
      return cred === credentials ? identity : null;
    },
    reserve:async (scope, deadlineMs)=>{
      calls.push(['begin',scope,deadlineMs]);
      if (!reserve || active || scope.bindingVersion!==version || scope.generation!==generation) return null;
      active = {id:ticketId,startedAtMs:stamp,deadlineAtMs:stamp+deadlineMs};
      return active;
    },
    fetcher:async (_url,opts)=>{
      calls.push(['lookup',JSON.parse(opts.body)]);
      return {status:httpStatus,json:async()=>({ok:true,result:observation})};
    },
    complete:async (scope,ticket,o)=>{
      calls.push(['finish',scope,ticket,o]);
      if (!commit || scope.bindingVersion!==version || scope.generation!==generation || ticket.id !== active?.id) return {applied:false,leaseUntilMs:null};
      active=null;
      if (o.status === 'member' && stamp < ticket.deadlineAtMs)
        lease = Math.min(ticket.startedAtMs + scope.freshnessMs,o.upstreamExpiryMs ?? Infinity);
      else if (o.status === 'not_member') lease = null;
      // On unknown only the previous independent lease may remain, unextended.
      if (lease <= stamp) lease = null;
      return {applied:true,leaseUntilMs:lease};
    }
  };
  return {
    calls,deps,config:{...config,...policy},
    stamp:()=>stamp,move:ms=>stamp+=ms,
    lease:()=>lease,setLease:ms=>{lease=ms;},
    rebind:()=>++version,newPolicy:()=>++generation,
    refresh: (input=credentials)=>createStagingLeaseRefresher({...config,...policy},deps)(input)
  };
}

test('disabled by default; invalid configured policy fails closed; neither calls dependencies',async()=>{
  for (const p of [undefined,{}, {mode:'off'}]) {
    const f=fixture();
    assert.deepEqual(await createStagingLeaseRefresher(p,f.deps)(credentials),{status:'disabled'});
    assert.deepEqual(f.calls,[]);
  }
  for(const policy of [{mode:'other'},{channelId:'@fixture'},{generation:0},{generation:'1'},{freshnessMs:0},{freshnessMs:300001},{token:'invalid'},{timeoutMs:5001}]) {
    const f=fixture({policy});
    assert.deepEqual(await f.refresh(),unavailable);
    assert.deepEqual(f.calls,[]);
  }
});

test('rejects unauthorized credential and incomplete binding before reserving or looking up',async()=>{
  const f=fixture();
  assert.deepEqual(await f.refresh({telegramId:user,sessionId}),unavailable);
  assert.deepEqual(f.calls,[['identity']]);
  for(const identity of [null,{...bound,telegramId:'312005'},{...bound,actorKey:undefined},{...bound,bindingVersion:0}]) {
    const f=fixture({identity});
    assert.deepEqual(await f.refresh(),unavailable);
    assert.deepEqual(f.calls,[['identity']]);
  }
});

test('reserves first, observes the exact pin/identity, completes once; no Telegram numeric ID in SQL arguments or output',async()=>{
  const f=fixture();
  assert.deepEqual(await f.refresh(),{status:'member',expiresAtMs:f.stamp()+30000});
  assert.deepEqual(f.calls.map(c=>c[0]),['identity','begin','lookup','finish']);
  assert.deepEqual(f.calls[2][1],{chat_id:channelId,user_id:user});
  const scope={sessionId,actorKey,bindingVersion:1,channelId,generation:1,freshnessMs:30000};
  assert.deepEqual(f.calls[1],[ 'begin',scope,5000 ]);
  assert.deepEqual(f.calls[3],[ 'finish',scope,{id:ticketId,startedAtMs:f.stamp(),deadlineAtMs:f.stamp()+5000},{status:'member'} ]);
  assert.equal(f.lease(),f.stamp()+30000);
});

test('absence of an exclusive reservation means no Telegram call or unauthorized completion',async()=>{
  const f=fixture({reserve:false});
  assert.deepEqual(await f.refresh(),unavailable);
  assert.deepEqual(f.calls.map(c=>c[0]),['identity','begin']);
});

test('negative clears previous lease; unavailable never extends or creates one',async()=>{
  for(const [args,want] of [
    [{observation:{...member,status:'left'}},{status:'not_member'}],
    [{observation:{...member,status:'kicked'}},{status:'not_member'}],
    [{httpStatus:429},unavailable],[{httpStatus:503},unavailable],
    [{observation:{...member,user:{id:user+1,is_bot:false}}},unavailable],
    [{observation:{...member,until_date:1}},unavailable]
  ]) {
    const f=fixture(args);
    const previous=f.stamp()+1000;
    f.setLease(previous);
    assert.deepEqual(await f.refresh(),want);
    assert.equal(f.lease(),want.status==='not_member'?null:previous);
    assert.deepEqual(f.calls[3][3],want);
    assert.deepEqual(f.calls.map(c=>c[0]),['identity','begin','lookup','finish']);
  }
});

test('lease cap from reservation start, never completion; upstream expiry can only shorten it',async()=>{
  const f=fixture({policy:{freshnessMs:300000}});
  const fetcher=f.deps.fetcher;
  f.deps.fetcher=async (...args)=>{f.move(600);return fetcher(...args);};
  const started=f.stamp();
  assert.deepEqual(await f.refresh(),{status:'member',expiresAtMs:started+300000});
  assert.equal(f.lease(),started+300000);
  const exp=Math.floor(Date.now()/1000)+15;
  const early=fixture({policy:{freshnessMs:300000},observation:{...member,until_date:exp}});
  assert.deepEqual(await early.refresh(),{status:'member',expiresAtMs:exp*1000});
  assert.deepEqual(early.calls[3][3],{status:'member',upstreamExpiryMs:exp*1000});
  assert.equal(early.lease(),exp*1000);
});

test('late response/expired upstream inside reservation window cannot confer positive state',async()=>{
  for(const [advance,expiry] of [[5000,undefined],[2000,Math.floor(Date.now()/1000)+1]]) {
    const f=fixture({observation:{...member, ...(expiry===undefined?{}:{until_date:expiry})}});
    const fetcher=f.deps.fetcher;
    f.deps.fetcher=async (...args)=>{f.move(advance);return fetcher(...args);};
    assert.deepEqual(await f.refresh(),unavailable);
    assert.deepEqual(f.calls[3][3],unavailable);
    assert.equal(f.lease(),null);
  }
});

test('changed binding or generation while observing, or lost CAS, cannot report member',async()=>{
  for(const [change,commit] of [[f=>f.rebind(),true],[f=>f.newPolicy(),true],[()=>{},false]]) {
    const f=fixture({commit});
    const fetcher=f.deps.fetcher;
    f.deps.fetcher=async (...args)=>{change(f);return fetcher(...args);};
    assert.deepEqual(await f.refresh(),unavailable);
    assert.equal(f.lease(),null);
  }
});

test('DB expiry beyond policy cap or past expiry, missing/invalid completion, and exceptions are unavailable',async()=>{
  for(const result of [{applied:true,leaseUntilMs:NaN},{applied:true,leaseUntilMs:0},
    {applied:true,leaseUntilMs:Date.now()+999999},{applied:false,leaseUntilMs:Date.now()+1000},
    true, null]) {
    const f=fixture();
    f.deps.complete=async()=>result;
    assert.deepEqual(await f.refresh(),unavailable);
  }
  for (const method of ['resolveAuthenticatedIdentity','reserve','complete']) {
    const f=fixture();
    f.deps[method]=async()=>{throw Error('sensitive fixture error '+user);};
    assert.deepEqual(await f.refresh(),unavailable);
  }
});

test('first unknown never grants a lease; an existing unknown lease expires independently',async()=>{
  for(const previousMs of [null, 1000, -1000]){
    const f=fixture({httpStatus:503});
    const previous=previousMs===null?null:f.stamp()+previousMs;
    f.setLease(previous);
    assert.deepEqual(await f.refresh(),unavailable);
    assert.equal(f.lease(),previousMs>0?previous:null);
    if (f.lease()!==null) {
      f.move(1000);
      assert.equal(f.lease()<=f.stamp(),true);
    }
  }
});

test('two in-flight refreshes require a single exclusive per-actor reservation',async()=>{
  const f=fixture();
  const response=f.deps.fetcher;
  let release, begun;
  const blocking=new Promise(resolve=>{release=resolve;});
  const ready=new Promise(resolve=>{begun=resolve;});
  f.deps.fetcher=async (...args)=>{begun();await blocking;return response(...args);};
  const first=f.refresh();
  await ready;
  assert.deepEqual(await f.refresh(),unavailable);
  release();
  assert.deepEqual(await first,{status:'member',expiresAtMs:f.stamp()+30000});
  assert.equal(f.calls.filter(c=>c[0]==='lookup').length,1);
  assert.equal(f.calls.filter(c=>c[0]==='finish').length,1);
});

test('reject malformed ticket and never query with an already expired reservation',async()=>{
  for (const ticket of [
    {id:ticketId,startedAtMs:500,deadlineAtMs:5501},
    {id:'malformed',startedAtMs:500,deadlineAtMs:5500},
    {id:ticketId,startedAtMs:500,deadlineAtMs:500}
  ]) {
    const f=fixture();
    f.deps.reserve=async()=>ticket;
    assert.deepEqual(await f.refresh(),unavailable);
    assert.deepEqual(f.calls,[['identity']]);
  }
  const f=fixture();
  const reserve=f.deps.reserve;
  f.deps.reserve=async (...args)=>{const ticket=await reserve(...args);f.move(5000);return ticket;};
  assert.deepEqual(await f.refresh(),unavailable);
  assert.deepEqual(f.calls.map(c=>c[0]),['identity','begin','finish']);
  assert.deepEqual(f.calls[2][3],unavailable);
});

test('an otherwise valid DB commit returned after its deadline cannot report member',async()=>{
  const f=fixture();
  const complete=f.deps.complete;
  f.deps.complete=async (...args)=>{const r=await complete(...args);f.move(5000);return r;};
  assert.deepEqual(await f.refresh(),unavailable);
});
