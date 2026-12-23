import {createRequire} from 'node:module';
import {readFile} from 'node:fs/promises';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
const require=createRequire(process.env.OWL_DB_DEPS+'/package.json');
const {PGlite}=require('@electric-sql/pglite');
const db=await PGlite.create(); const checks=[];
const q=async(s,p=[]) => (await db.query(s,p)).rows;
const id=i=>'00000000-0000-4000-8000-'+(''+i).padStart(12,'0');
const take=async(who,act,seq)=> (await q('select * from quota_lab.admit($1,$2,$3)',[who,act,id(seq)]))[0];
const expected=async(who,act,seq,want)=>{const a=await take(who,act,seq); assert.equal(a.decision,want);return a};
try {
 await db.exec('create role quota_edge_fixture; create role anonymous_fixture; create role authenticated_fixture;');
 // In-memory PGlite uses its own DB name. Only for isolated test; native installer remains guarded.
 assert.equal((await q('select current_database() as n'))[0].n,'template1');
 const sql=await readFile(new URL('./quota-lab.sql',import.meta.url),'utf8');
 await assert.rejects(db.exec(sql),/expected disposable quota lab/);await db.exec('rollback');
 await db.exec("set owl.quota_lab='local-synthetic-only'");
 await db.exec(sql.replace("current_database() NOT LIKE 'quota_lab%'", "current_database() <> 'template1'"));
 checks.push('install rejects missing lab guard; using throwaway PGlite db with a test-only name substitution');
 await db.exec('set role quota_edge_fixture');
 await expected(101,'support',1,'new'); await expected(101,'support',1,'previous');await expected(101,'support',2,'new');await expected(101,'support',3,'new');
 const lim=await expected(101,'support',4,'limited');assert(lim.retry_seconds>=598&&lim.retry_seconds<=600);
 await expected(101,'support',1,'previous');await expected(102,'support',1,'new');await expected(101,'notify',1,'new');
 checks.push('support burst, same immutable request replay, separate accounts/actions and retry-after');
 await db.exec('reset role');assert.equal((await q("select count(*)::int as n from quota_lab.receipt where actor=101 and action='support'"))[0].n,3);
 await db.exec("update quota_lab.receipt set admitted_at=clock_timestamp()-interval '10 minutes 1 second' where actor=101 and action='support'");
 await db.exec('set role quota_edge_fixture');await expected(101,'support',4,'new');
 for(let seq=1;seq<=12;seq++)await expected(201,'notify',seq,'new');
 const n=await expected(201,'notify',13,'limited'); assert(n.retry_seconds>=58&&n.retry_seconds<=60);
 checks.push('denials do not consume durable admissions; burst releases naturally at rolling boundary');
 await db.exec('reset role');
 await db.exec("insert into quota_lab.actor_action values(301,'support');insert into quota_lab.receipt select 301,'support',('00000000-0000-4000-8000-'||lpad(i::text,12,'0'))::uuid,clock_timestamp()-interval '2 hours' from generate_series(1,12) i");
 await db.exec('set role quota_edge_fixture');const daily=await expected(301,'support',20,'limited');assert(daily.retry_seconds>79000&&daily.retry_seconds<=79200);
 await db.exec('reset role');await db.exec("update quota_lab.receipt set admitted_at=clock_timestamp()-interval '25 hours' where actor=301");
 await db.exec('set role quota_edge_fixture');await expected(301,'support',20,'new');await expected(301,'support',1,'previous');
 checks.push('long rolling bucket has own ceiling; old receipt still deduplicates after quota reset');
 for(const role of ['anonymous_fixture','authenticated_fixture']){
  await db.exec('reset role');
  assert.equal((await q("select has_function_privilege($1::name,'quota_lab.admit(bigint,text,uuid)','execute') as permitted",[role]))[0].permitted,false);
  await db.exec('set role '+role);
  await assert.rejects(take(401,'support',1),/permission denied/);
 }
 checks.push('both ordinary fixture roles denied private SQL access');
 await db.exec('reset role;set role quota_edge_fixture');await assert.rejects(take(101,'other',23),/invalid quota operation/);
 await db.exec('begin isolation level repeatable read');await assert.rejects(take(101,'support',99),/read committed required/);await db.exec('rollback');
 checks.push('unsupported action and unexpected transaction isolation fail closed');
 console.log(JSON.stringify({kind:'synthetic PGlite serial transactions (not concurrent workers)',engine:(await q('select version() as v'))[0].v,checks},null,2));
} finally {await db.close()}
