import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHandler} from './src/api/channel-readiness/check.mjs';
const origin='https://ourwishlist-private-staging.vercel.app';
const url=origin+'/api/channel-readiness/check';
const req=(options={})=>new Request(url,{method:'POST',headers:{origin,'sec-fetch-site':'same-origin'},...options});
test('canonical only, POST only, no request body, no origin bypass or early token access',async()=>{
 let reads=0,calls=0;
 const handler=createHandler(()=>{reads++;return 'secret';},async()=>{calls++;return {status:'ready'};});
 for(const [request,status] of [
  [new Request(url),405],[req({headers:{}}),403],[req({headers:{origin:'https://other.invalid'}}),403],[req({headers:{origin,'sec-fetch-site':'cross-site'}}),403],
  [req({body:'{}'}),400],[new Request(url+'?x=1',{method:'POST',headers:{origin}}),404],[new Request('https://preview.invalid/api/channel-readiness/check',{method:'POST',headers:{origin}}),404]
 ])assert.equal((await handler(request)).status,status);
 assert.deepEqual([reads,calls],[0,0]);
});
test('valid fixed request returns only fixed result, never IDs/token',async()=>{
 const handler=createHandler(()=> 'secret',async cfg=>{assert.deepEqual(cfg,{token:'secret',expectedBot:'testwishlistbot',channel:'@dsad865'});return {status:'ready',channelId:-100123};});
 const r=await handler(req());assert.equal(r.status,200);assert.deepEqual(await r.json(),{status:'ready'});
 assert.equal(r.headers.get('cache-control'),'private, no-store, max-age=0');
 assert.equal(r.headers.get('access-control-allow-origin'),null);
});
test('unknown or thrown status is fail closed',async()=>{
 for(const probe of [async()=>({status:'secret'}),async()=>{throw new Error('secret');}]){
  const r=await createHandler(()=> 'secret',probe)(req());assert.equal(r.status,503);assert.deepEqual(await r.json(),{status:'unavailable'});
 }
});
