import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createStrictSnapshotSync, createFixtureRead } from './strict-sync.mjs';

// Synthetic-only manual clock and transport. No SDK, browser, credentials or network.
const fakeClock = () => {
  let t = 0, id = 0;
  const timers = new Map();
  return {
    now: () => t,
    setTimer(fn, ms) { const i = ++id; timers.set(i, { fn, at: t + ms }); return i; },
    clearTimer(i) { timers.delete(i); },
    count: () => timers.size,
    advance(ms) {
      const target = t + ms;
      for (;;) {
        const next = [...timers.entries()].sort((a,b) => a[1].at - b[1].at)[0];
        if (!next || next[1].at > target) break;
        timers.delete(next[0]); t = next[1].at; next[1].fn();
      }
      t = target;
    }
  };
};
const deferred = () => { let resolve, reject; const promise = new Promise((a,b) => {resolve=a; reject=b;}); return {promise,resolve,reject}; };
const ok = (text='fixture-a', maxAgeMs=100) => ({ kind:'allowed', maxAgeMs, snapshot:{items:[{id:text}]}});
const denied = {kind:'denied'};
const unavailable = {kind:'unavailable'};
const settle = async () => { for(let i=0;i<5;i++) await Promise.resolve(); };
function browser(fetchSnapshot, options={}) {
  const clock=fakeClock(), history=[];
  const sync=createStrictSnapshotSync({fetchSnapshot, publish:s=>history.push(s), ...clock, pollMs:30, timeoutMs:40, maxAgeMs:100, ...options});
  return {clock,history,sync,last:()=>history.at(-1)};
}
const closed = (kind) => ({kind,snapshot:null});

test('loads the authorized full snapshot and replaces it on the next poll (including removed rows)', async () => {
  let request=0;
  const b=browser(async () => ++request===1 ? ok() : ok('fixture-b'));
  await b.sync.start('scope-a');
  assert.deepEqual(b.last(),{kind:'allowed',snapshot:ok().snapshot});
  b.clock.advance(30); await settle();
  assert.deepEqual(b.last(),{kind:'allowed',snapshot:ok('fixture-b').snapshot});
  assert.equal(request,2);
});
test('server denies current scope: clear rows, no new automatic polls, explicit retry allowed', async () => {
  let reply=ok(), requests=0;
  const b=browser(async()=>{requests++;return reply;});
  await b.sync.start('scope-a'); reply=denied; await b.sync.refresh();
  assert.deepEqual(b.last(),closed('denied'));
  b.clock.advance(1000); assert.equal(requests,2);
  reply=ok('fixture-b'); await b.sync.refresh();
  assert.deepEqual(b.last(),{kind:'allowed',snapshot:reply.snapshot});
});
test('unavailable, malformed, or rejected transport cannot retain previously rendered rows', async()=>{
  const errors=[()=>unavailable,()=>({...ok(),maxAgeMs:NaN}),()=>({...ok(),snapshot:null}),()=>({kind:'unknown',snapshot:ok().snapshot}),()=>{throw new Error('fixture');}];
  for(const respond of errors){
    let next=()=>ok(); const b=browser(async()=>next());
    await b.sync.start('scope-a'); next=respond; await b.sync.refresh();
    assert.deepEqual(b.last(),closed('unavailable'));assert.equal(b.clock.count(),0);
  }
});
test('duplicate refresh calls coalesce; one old request cannot publish after scope replacement', async()=>{
  const a=deferred(), c=deferred(), calls=[];
  const b=browser(({scope,signal})=>{calls.push({scope,signal});return scope==='scope-a'?a.promise:c.promise;});
  const old=b.sync.start('scope-a'); b.sync.refresh(); assert.equal(calls.length,1);
  const current=b.sync.start('scope-b');assert.equal(calls.length,2);assert.equal(calls[0].signal.aborted,true);
  c.resolve(ok('fixture-b'));await current;
  a.resolve(ok('fixture-a'));await old;
  assert.deepEqual(b.last(),{kind:'allowed',snapshot:ok('fixture-b').snapshot});
});
test('logout synchronously clears data, cancels work, and rejects late responses', async()=>{
  const pending=deferred();let calls=0, signal;
  const b=browser((request)=>{signal=request.signal;return ++calls===1?ok():pending.promise;});
  await b.sync.start('scope-a');const p=b.sync.refresh(); b.sync.stop();
  assert.deepEqual(b.last(),closed('stopped'));assert.equal(signal.aborted,true);assert.equal(b.clock.count(),0);
  pending.resolve(ok('fixture-late'));await p;await b.sync.refresh();
  assert.deepEqual(b.last(),closed('stopped'));assert.equal(calls,2);
});
test('expiry clears immediately even if a renewal transport ignores abort', async()=>{
  const pending=deferred();let calls=0, signal;
  const b=browser((r)=>{signal=r.signal;return ++calls===1?ok('fixture-a',25):pending.promise;});
  await b.sync.start('scope-a');const p=b.sync.refresh();b.clock.advance(25);
  assert.deepEqual(b.last(),closed('expired'));assert.equal(signal.aborted,true);
  assert.equal(b.clock.count(),0);pending.resolve(ok('fixture-late'));await p;
  assert.deepEqual(b.last(),closed('expired'));
});
test('request latency consumes validity and already stale replies never paint', async()=>{
  const pending=deferred();const b=browser(()=>pending.promise);
  const p=b.sync.start('scope-a');b.clock.advance(20);pending.resolve(ok('fixture-a',20));await p;
  assert.deepEqual(b.last(),closed('expired'));
  assert.equal(b.history.some(s=>s.kind==='allowed'),false);
});
test('timeout clears and bounds a stuck first request', async()=>{
  let signal;const pending=deferred(),b=browser(r=>{signal=r.signal;return pending.promise;});
  const p=b.sync.start('scope-a');b.clock.advance(40);
  assert.deepEqual(b.last(),closed('unavailable'));assert.equal(signal.aborted,true);assert.equal(b.clock.count(),0);
  pending.resolve(ok());await p;assert.deepEqual(b.last(),closed('unavailable'));
});
test('suspension clears, pauses all requests, and resume requires a fresh verdict', async()=>{
  let next=ok(), calls=0; const b=browser(async()=>{calls++;return next;});
  await b.sync.start('scope-a');b.sync.pause();await b.sync.refresh();
  b.clock.advance(1000);assert.equal(calls,1);assert.deepEqual(b.last(),closed('paused'));
  next=denied;await b.sync.resume();assert.deepEqual(b.last(),closed('denied'));assert.equal(calls,2);
});
test('validity is capped by local policy even when the server claims a longer duration',async()=>{
  const b=browser(async()=>ok('fixture-a',100000),{pollMs:500});
  await b.sync.start('scope-a');b.clock.advance(99);
  assert.equal(b.last().kind,'allowed');b.clock.advance(1);
  assert.deepEqual(b.last(),closed('expired'));
});

const validSession={subject:'subject-a',telegramId:'tg-a',sessionId:'session-a',expiresAt:400};
function server({session=validSession, lease={subject:'subject-a',telegramId:'tg-a',sessionId:'session-a',validUntil:100}, fixture=ok().snapshot, clock=fakeClock(), read, result}={}){
  const calls=[];let protectedReads=0,currentLease=lease;
  // Synthetic atomic adapter: all gates are evaluated before touching fixture.
  // No network is configured. This models, not verifies, a real DB transaction.
  const readFixture=createFixtureRead({now:clock.now, maxAgeMs:100,
    verifySession:async credential=>{calls.push(['session',credential]);return session;},
    readAuthorizedFixture:async context=>{
      calls.push(['atomic',context]);
      if(result)return result(context);
      const {verified,room}=context;
      if(!currentLease||room!=='fixture-room'||currentLease.subject!==verified.subject||currentLease.telegramId!==verified.telegramId||currentLease.sessionId!==verified.sessionId||clock.now()>=currentLease.validUntil||clock.now()>=verified.expiresAt)return null;
      protectedReads++;
      return {snapshot:read?await read(context):fixture,validUntil:currentLease.validUntil};
    }});
  return {readFixture,calls,clock,reads:()=>protectedReads,setLease:value=>{currentLease=value;}};
}
const input={credential:'synthetic-credential',room:'fixture-room',telegramId:'forged',subject:'forged',sessionId:'forged',validUntil:99999999};

test('server derives all identity fields from a verified session and delegates one atomic lease+room+snapshot read',async()=>{
  const s=server();const result=await s.readFixture(input);
  assert.deepEqual(result,ok());assert.deepEqual(s.calls,[['session',input.credential],['atomic',{verified:validSession,room:'fixture-room'}]]);assert.equal(s.reads(),1);
});
test('unverified, expired, or incomplete identities never query the atomic adapter or read fixture',async()=>{
  for(const session of [null,{subject:'subject-a',expiresAt:400},{...validSession,sessionId:null},{...validSession,expiresAt:0}]){
    const s=server({session});assert.deepEqual(await s.readFixture(input),denied);assert.equal(s.calls.length,1);assert.equal(s.reads(),0);
  }
});
test('missing or expired authoritative lease returns no content and never touches fixture',async()=>{
  for(const lease of [null,{...validSession,validUntil:0}]){
    const s=server({lease});assert.deepEqual(await s.readFixture(input),denied);assert.equal(s.reads(),0);
  }
});
test('revoked lease, other room, or session mismatch deny before fixture read, even when channel identity was previously confirmed',async()=>{
  const s=server(); assert.deepEqual(await s.readFixture({...input,room:'other-room'}),denied);assert.equal(s.reads(),0);
  for(const lease of [{...validSession,sessionId:'session-b',validUntil:100},{...validSession,telegramId:'tg-b',validUntil:100},{...validSession,subject:'subject-b',validUntil:100}]){
    s.setLease(lease);assert.deepEqual(await s.readFixture(input),denied);assert.equal(s.reads(),0);
  }
  s.setLease({...validSession,validUntil:100});await s.readFixture(input);assert.equal(s.reads(),1);
  s.setLease(null);assert.deepEqual(await s.readFixture(input),denied);assert.equal(s.reads(),1);
});
test('a separate transient check failure cannot extend an existing lease or replay a prior snapshot',async()=>{
  const clock=fakeClock(),s=server({clock,lease:{...validSession,validUntil:70}});
  assert.deepEqual(await s.readFixture(input),ok('fixture-a',70));
  // Refresh service failed transiently; it did NOT write anything to the lease.
  clock.advance(40);assert.deepEqual(await s.readFixture(input),ok('fixture-a',30));
  clock.advance(30);assert.deepEqual(await s.readFixture(input),denied);assert.equal(s.reads(),2);
});
test('server validity is bounded by the original lease, verified session and elapsed check/read time',async()=>{
  const clock=fakeClock();const s=server({clock,session:{...validSession,expiresAt:80},read:()=>{clock.advance(15);return ok().snapshot;}});
  assert.deepEqual(await s.readFixture(input),ok('fixture-a',65));
});
test('server discards results if atomic read fails, lease expires, or time budget expires',async()=>{
  const clock=fakeClock(); const s=server({clock,lease:{...validSession,validUntil:200},read:()=>{clock.advance(101);return ok().snapshot;}});
  assert.deepEqual(await s.readFixture(input),unavailable);
  const expired=server({result:()=>({validUntil:0,snapshot:ok().snapshot})});assert.deepEqual(await expired.readFixture(input),denied);
  const malformed=server({result:()=>({snapshot:ok().snapshot})});assert.deepEqual(await malformed.readFixture(input),unavailable);
  const broken=server({read:()=>{throw new Error('no raw errors');}}); assert.deepEqual(await broken.readFixture(input),unavailable);
});
