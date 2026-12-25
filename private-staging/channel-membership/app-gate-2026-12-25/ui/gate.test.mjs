import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createGate,toGateReply} from './gate.mjs';
function harness() {
 let t=1000,lease=null,status=null; const calls=[],checks=[],timers=new Map();
 const gate=createGate({
 check:({principal,signal})=>new Promise(resolve=>checks.push({principal,signal,resolve})),
 clear:()=>{calls.push('clear');lease=null;},
 show:x=>{status=x;calls.push(x.status);},
 mount:l=>{lease=l;calls.push('mount:'+l.principal);},
 now:()=>t,schedule:(fn,delay)=>{const k=Symbol();timers.set(k,{fn,due:t+delay});return k;},cancel:k=>timers.delete(k),
 });
 const advance=n=>{t+=n;for(const [k,v] of [...timers])if(v.due<=t){timers.delete(k);v.fn();}};
 return {gate,calls,checks,advance,lease:()=>lease,status:()=>status,answer:(kind,n=checks.length-1,extra={})=>checks[n].resolve({principal:checks[n].principal,status:kind,remainingMs:30000,...extra})};
}
test('deny, offline, absent identity fail closed before any mount/reads',async()=>{
 const h=harness();await h.gate.start(null);assert.equal(h.checks.length,0);assert.equal(h.status().status,'unavailable');
 for(const s of ['not_member','unavailable','unknown']) {const p=h.gate.start({principal:'A'});h.answer(s);await p;assert.equal(h.status().status,s==='unknown'?'unavailable':s);assert.equal(h.lease(),null);}
});
test('positive result opens only after check; invite draft preserved without auto-join',async()=>{
 const h=harness(),p=h.gate.start({principal:'A',invite:'demo1'});assert.equal(h.lease(),null);h.answer('not_member');await p;assert(h.status().invitePending);
 const q=h.gate.recheck();assert.equal(h.lease(),null);h.answer('member');await q;const lease=h.lease();assert.equal(lease.inviteDraft,'DEMO1');assert.equal(await lease.run(()=>42),42);
 assert.equal(h.calls.at(-1),'mount:A');
});
test('old check response cannot open changed identity; old invite lost',async()=>{
 const h=harness();const a=h.gate.start({principal:'A',invite:'ABC'}),b=h.gate.start({principal:'B'});assert(h.checks[0].signal.aborted);h.answer('member',0);await a;assert.equal(h.lease(),null);h.answer('member',1);await b;assert.equal(h.lease().principal,'B');assert.equal(h.lease().inviteDraft,null);
});
test('response principal mismatch and malformed/expired lifetime close',async()=>{
 for(const data of [{principal:'B'},{remainingMs:'50000'},{remainingMs:-1}]){const h=harness(),p=h.gate.start({principal:'A'});h.answer('member',0,data);await p;assert.equal(h.lease(),null);}
});
test('expiry and authoritative denial clear immediately and discard even non-abortable pending data',async()=>{
 const h=harness();const p=h.gate.start({principal:'A'});h.answer('member');await p;const lease=h.lease();let finish;
 const task=lease.run(()=>new Promise(r=>finish=r));h.advance(30000);assert.equal(h.status().status,'expired');assert.equal(h.lease(),null);assert(lease.signal.aborted);finish('sensitive A');assert.equal(await task,undefined);assert.equal(await lease.run(()=>{throw Error('must not execute');}),undefined);
 const q=h.gate.recheck();h.answer('member');await q;h.lease().revoke('not_member');assert.equal(h.status().status,'not_member');assert.equal(h.lease(),null);
});
test('visibility suspend clears protected UI, requires independently reverified principal',async()=>{
 const h=harness();const p=h.gate.start({principal:'A'});h.answer('member');await p;h.gate.suspend();assert.equal(h.lease(),null);await h.gate.resume();assert.equal(h.status().status,'unavailable');
 const q=h.gate.start({principal:'A',invite:'X'});h.answer('member');await q;h.gate.suspend();const r=h.gate.resume({principal:'A'});h.answer('member');await r;assert.equal(h.lease().inviteDraft,'X');
});
test('disabled only server reply; policy cannot remain fresh indefinitely',async()=>{
 const h=harness(),p=h.gate.start({principal:'A',status:'disabled'});assert.equal(h.lease(),null);h.answer('disabled',0,{remainingMs:undefined});await p;assert(h.lease());h.advance(60000);assert.equal(h.lease(),null);assert.equal(h.status().status,'expired');
});
test('transport transient during explicit retry never extends an old lease',async()=>{
 const h=harness(),p=h.gate.start({principal:'A'});h.answer('member');await p;const lease=h.lease();h.advance(1000);const q=h.gate.recheck();h.answer('unavailable');await q;assert.equal(h.lease(),null);assert(!lease.isCurrent());
});

test('monotonic grant is bounded from request start; missing server time fails closed',async()=>{
 const b={status:'member',expiresAtMs:20_000};
 assert.equal(toGateReply({principal:'A',body:b,serverTimeMs:10_000}).status,'unavailable');
 const normalized=toGateReply({principal:'A',body:b,serverTimeMs:10_000,uncertaintyMs:1000});
 assert.equal(normalized.remainingMs,9000);
 const h=harness(),p=h.gate.start({principal:'A'});h.advance(5000);h.answer('member',0,{remainingMs:9000});await p;
 assert.ok(h.lease());h.advance(4000);assert.equal(h.lease(),null);assert.equal(h.status().status,'expired');
});
