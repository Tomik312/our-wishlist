import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const src=readFileSync(new URL('./app-controller.js',import.meta.url),'utf8');
// Source contract checks only; see staged browser suite for behavior. Extracted
// pure snapshot parser executes the actual implementation, no DOM or SDK.
const parserBody=()=>{
 const match=src.match(/\/\/ STRICT_SNAPSHOT_PARSER_START\n([\s\S]+?)\n\/\/ STRICT_SNAPSHOT_PARSER_END/);
 assert.ok(match,'a pure strict snapshot parser must exist');
 return Function(`${match[1]}\nreturn parseStrictRoomSnapshot;`)();
};
test('legacy boot runs only when explicit staging sentinel is absent',()=>{
 assert.match(src,/if \(!strictStageRequested\) runController\(\);/);
 assert.match(src,/export function startProtectedController\(/);
 assert.match(src,/strictControllerStarted/);
});
test('strict transport uses authoritative RPC, never room topic',()=>{
 assert.match(src,/rpc\("owl_app_gate_snapshot", \{ p_room_id: requestedRoomId \}\)/);
 assert.match(src,/async function subscribeToRoom\(\) \{\s+if \(strict\) return;/);
 assert.match(src,/if \(strict\) return;\s+if \(!roomId \|\| !telegram/);
 assert.match(src,/function strictSdkFacade\(/);
});
test('strict snapshot distinguishes genuine empty, denied and wrong-room/malformed results',()=>{
 const parse=parserBody();
 assert.deepEqual(parse({status:'allowed',roomId:'room-a',items:[]},'room-a'),{kind:'allowed',items:[]});
 const row={id:'wish-a',room_id:'room-a',text:'synthetic'};
 assert.deepEqual(parse({status:'allowed',roomId:'room-a',items:[row]},'room-a'),{kind:'allowed',items:[row]});
 assert.deepEqual(parse({status:'denied',items:[row]},'room-a'),{kind:'denied'});
 for(const body of [null,{},[],{status:'allowed',roomId:'room-b',items:[]},{status:'allowed',roomId:'room-a',items:[{...row,room_id:'room-b'}]},{status:'allowed',roomId:'room-a',items:[row,row]},{status:'allowed',roomId:'room-a',items:null}])assert.deepEqual(parse(body,'room-a'),{kind:'unavailable'});
});
test('strict controller invalidates room and flight before dropping snapshot, and never invokes legacy register',()=>{
 assert.match(src,/function dispose\(\) \{/);
 assert.match(src,/strictRoomAbort\.abort\(\)/);
 assert.match(src,/const registration = strict \? await strictRegistration\(\) : await registerTelegramProfile\(\);/);
 assert.match(src,/supabaseClient = strict \? strictSdkFacade\(protectedContext\.supabaseClient\) : window\.supabase\.createClient/);
});

function facade(allowed,loseAccess){
 const match=src.match(/(function strictSdkFacade\(client\) \{[\s\S]+?)\n      function loseAccess\(/);
 assert.ok(match,'strict facade implementation');
 const requireAccess=()=>{if(!allowed())throw new Error('not admitted');};
 return Function('requireAccess','loseAccess',`${match[1]}\nreturn strictSdkFacade;`)(requireAccess,loseAccess);
}
const deferred=()=>{let resolve;const promise=new Promise(r=>resolve=r);return {promise,resolve};};

test('strict facade permits only stage Data API calls and rejects before the transport on revoked lease',async()=>{
 let allowed=true, calls=0;
 const builder={select(){return this;},then(resolve,reject){calls++;return Promise.resolve({data:[]}).then(resolve,reject);}};
 const client={from(){return builder;},rpc(){return builder;},channel(){throw new Error('never');}};
 const sdk=facade(()=>allowed,()=>{allowed=false;})(client);
 assert.equal(sdk.channel,undefined);assert.equal(sdk.functions,undefined);assert.equal(sdk.auth,undefined);
 assert.deepEqual(await sdk.from('fixture').select('id'),{data:[]});assert.equal(calls,1);
 const query=sdk.from('fixture').select('id');allowed=false;
 await assert.rejects(async()=>await query);assert.equal(calls,1);
 assert.throws(()=>sdk.from('fixture'));
});
test('strict facade discards a late successful transport result and closes on verified forbidden response',async()=>{
 let allowed=true,closed=0;
 const pending=deferred();
 const sdk=facade(()=>allowed,()=>{closed++;allowed=false;})({rpc(){return pending.promise;}});
 const flight=Promise.resolve(sdk.rpc('fixture'));await Promise.resolve();allowed=false;pending.resolve({data:'synthetic'});
 await assert.rejects(flight);assert.equal(closed,0);
 allowed=true;
 const refused=facade(()=>allowed,()=>{closed++;allowed=false;})({rpc(){return Promise.resolve({data:null,error:{code:'42501',message:'sensitive synthetic'},status:403});}});
 await assert.rejects(async()=>await refused.rpc('fixture'),/Strict Staging access unavailable/);assert.equal(closed,1);
});

test('single-flight snapshot does not replay a pre-write snapshot: one trailing nonquiet read',async()=>{
 const match=src.match(/(function loadRoomItems\(options = \{\}\) \{[\s\S]+?)\n\s+async function loadRoomItemsCore/);
 assert.ok(match,'actual single-flight implementation');
 const first=deferred(),second=deferred();let calls=0;
 const core=()=>++calls===1?first.promise:second.promise;
 const load=Function('loadRoomItemsCore',`const strict=true; let roomSession=1,roomId='fixture',strictSnapshotFlight=null,listLoadSequence=0,disposed=false; const currentAccess=()=>true, requireFullSync=()=>{},loseAccess=()=>{}; ${match[1]}\nreturn loadRoomItems;`)(core);
 const initial=load({quiet:true});assert.equal(calls,1);
 const poll=load({quiet:true});assert.equal(poll,initial);assert.equal(calls,1);
 const afterWrite=load();const afterSecondWrite=load();assert.equal(afterWrite,initial);assert.equal(afterSecondWrite,initial);
 first.resolve(false);await Promise.resolve();await Promise.resolve();assert.equal(calls,2);
 second.resolve(true);assert.equal(await afterWrite,true);assert.equal(await initial,true);assert.equal(calls,2);
});
