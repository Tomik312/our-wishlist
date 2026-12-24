import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { createDraftIntent, createSupportHandler, toSupportResponse } from './support-intent.mjs';

const deps=createRequire(process.env.OWL_DB_DEPS+'/package.json');
const { PGlite } = deps('@electric-sql/pglite');
let i=0;
const uuid=()=>'00000000-0000-4000-8000-'+String(++i).padStart(12,'0');

test('client reuses an ID for retries, separates actor/content/topic, ignores stale ACK',()=>{
 const draft=createDraftIntent(uuid);
 const a=draft.prepare('login-1','bug',' note ');
 assert.equal(draft.prepare('login-1','bug','note').id,a.id);
 const b=draft.prepare('login-1','bug','edited');
 assert.notEqual(b.id,a.id);draft.acknowledge(a.id);
 assert.equal(draft.prepare('login-1','bug','edited').id,b.id);
 const c=draft.prepare('login-1','usability','edited');assert.notEqual(c.id,b.id);
 const d=draft.prepare('login-2','usability','edited');assert.notEqual(d.id,c.id);
 draft.acknowledge(d.id);assert.notEqual(draft.prepare('login-2','usability','edited').id,d.id);
 draft.discard();
 assert.throws(()=>draft.prepare('', 'bug','hello'));
 assert.throws(()=>draft.prepare('login-1','bad','hello'));
 assert.throws(()=>draft.prepare('login-1','bug','   '));
});

test('edge contract and real SQL admission on disposable PGlite: repeated/changed/unknown/limited',async()=>{
 const db=await PGlite.create();
 const q=async(s,p=[]) => (await db.query(s,p)).rows;
 const one=async(s,p)=> (await q(s,p))[0];
 const fixtureKey=await crypto.subtle.generateKey({name:'HMAC',hash:'SHA-256',length:256},false,['sign']);
 try {
  await db.exec('create role quota_edge_fixture; create role authenticated_fixture;');
  assert.equal((await one('select current_database() as n')).n,'template1');
  for(const name of ['quota-lab.sql','support-intent-lab.sql']){
   const source=await readFile(new URL(name,import.meta.url),'utf8');
   await assert.rejects(db.exec(source),/expected disposable quota lab/);await db.exec('rollback');
   await db.exec("set owl.quota_lab='local-synthetic-only'");
   await db.exec(source.replace("current_database() NOT LIKE 'quota_lab%'","current_database() <> 'template1'"));
   await db.exec("reset owl.quota_lab");
  }
  await db.exec('set role authenticated_fixture');
  await assert.rejects(q("select * from quota_lab.prepare_support($1,$2,$3)",[77,uuid(),'0'.repeat(64)]),/permission denied/);
  await db.exec('reset role;set role quota_edge_fixture');
  let accepted=0,mode='ok',failAdmission=false,failAck=false,loseAckResponse=false,admissions=0;
  const handler=createSupportHandler({tagKey:fixtureKey,admit:async(a,id,t)=>{
    admissions++;if(failAdmission)throw Error('fixture store unavailable');
    return await one('select * from quota_lab.prepare_support($1,$2,$3)',[a,id,t]);
  },acknowledge:async(a,id,t)=>{
    if(failAck)throw Error('fixture unavailable after sink');
    const ack=(await one('select quota_lab.ack_support($1,$2,$3) as ok',[a,id,t])).ok;
    if(loseAckResponse)throw Error('fixture committed but reply lost');
    return ack;
  },attempt:async(payload)=>{
    // Only injected synthetic sink, no Telegram transport or external fetch.
    accepted++;return mode==='ok' ? true : Promise.reject(Error('synthetic ambiguous acknowledgement'));
  }});
  const call=(actor,id,text='synthetic only',topic='bug')=>handler(actor,{id,topic,message:text});
  const a=uuid();
  assert.equal((await call(null,a)).status,403);
  assert.equal((await call(77,'bad')).status,400);
  assert.equal((await call(77,a,'','bug')).status,400);
  assert.equal((await call(77,a,'test','wrong')).status,400);assert.equal(admissions,0);
  assert.deepEqual(await call(77,a),{status:200,state:'acknowledged'});
  assert.deepEqual(await call(77,a),{status:200,state:'acknowledged'});assert.equal(accepted,1);
  assert.deepEqual(await call(77,a,'different'),{status:409,state:'intent_conflict'});
  assert.deepEqual(await call(77,a,'synthetic only','idea'),{status:409,state:'intent_conflict'});assert.equal(accepted,1);
  assert.equal((await call(78,a)).state,'acknowledged');assert.equal(accepted,2);
  const b=uuid();mode='unknown';
  assert.deepEqual(await call(77,b),{status:202,state:'unconfirmed'});
  mode='ok';assert.deepEqual(await call(77,b),{status:202,state:'unconfirmed'});assert.equal(accepted,3);
  const c=uuid();failAck=true;
  assert.equal((await call(77,c)).state,'unconfirmed');failAck=false;
  assert.equal((await call(77,c)).state,'unconfirmed');assert.equal(accepted,4);
  const d=uuid();const capped=await call(77,d);assert.equal(capped.state,'limited');assert.equal(capped.status,429);
  assert.ok(capped.retrySeconds<=600 && capped.retrySeconds>0);assert.equal(accepted,4);
  const http=toSupportResponse(capped);assert.equal(http.status,429);assert.equal(http.headers.get('Retry-After'),String(capped.retrySeconds));
  assert.equal(http.headers.get('Cache-Control'),'no-store');assert.deepEqual(await http.json(),{state:'limited'});
  failAdmission=true;assert.equal((await call(79,uuid())).status,503);assert.equal(accepted,4);
  assert.deepEqual(await q("select column_name from information_schema.columns where table_schema='quota_lab' and table_name='support_attempt' order by ordinal_position"),['actor','action','request_id','payload_tag','acknowledged'].map(column_name=>({column_name})));
  assert.equal((await one("select count(*)::int as n from quota_lab.receipt where actor=77")).n,3);
  // A prior receipt created by the original prototype must never imply delivery or authorize resending.
  failAdmission=false;const legacy=uuid();
  assert.equal((await one("select * from quota_lab.admit(800,'support',$1)",[legacy])).decision,'new');
  assert.equal((await call(800,legacy)).state,'unconfirmed');assert.equal(accepted,4);
  const lost=uuid();loseAckResponse=true;assert.equal((await call(801,lost)).state,'unconfirmed');
  loseAckResponse=false;assert.equal((await call(801,lost)).state,'acknowledged');assert.equal(accepted,5);
 }finally{await db.close()}
});
