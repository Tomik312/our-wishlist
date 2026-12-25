import {test} from 'node:test';
import assert from 'node:assert/strict';
import {checkTestBotChannel} from './src/server/bot-readiness.mjs';
import {createHandler} from './src/api/channel-readiness/check.mjs';
const token='100001:'+'X'.repeat(35),cfg={token,expectedBot:'fixture_bot',channel:'@fixture_channel'};
const bot={id:100001,username:'fixture_bot',is_bot:true},chat={id:-1001234567890,username:'fixture_channel',type:'channel'};
const member={status:'administrator',user:bot,can_manage_chat:true};
const origin='https://ourwishlist-private-staging.vercel.app',url=origin+'/api/channel-readiness/check';
const req = (opts={})=>new Request(url,{method:'POST',headers:{origin,'sec-fetch-site':'same-origin'},...opts});
test('network/HTTP/malformed failures give phase and fixed reason without text or secret',async()=>{
 for(const [phase,index] of [['bot',0],['channel',1],['rights',2]]) {
  for(const [reason,response] of [['network',()=>{throw Error(token);}],['api_401',()=>({status:401})],['api_429',()=>({status:429})],['malformed',()=>({status:200,json:async()=>({ok:true,result:null})})]]) {
   let n=0;
   const result=await checkTestBotChannel(cfg,async()=>n++===index?response():({status:200,json:async()=>({ok:true,result:[bot,chat,member][n-1]})}));
   assert.deepEqual(result,{status:'unavailable',phase,reason});
   assert.ok(!JSON.stringify(result).includes(token));
  }
 }
});
test('empty wrapped stream is accepted but nonempty stream denied before token access',async()=>{
 let reads=0;
 const diagnostics=[];
 const handler=createHandler(()=>{reads++;return token},async()=>({status:'ready'}),s=>diagnostics.push(s));
 const empty = new ReadableStream({start(c){c.close();}});
 assert.equal((await handler(req({body:empty,duplex:'half'}))).status,200);
 const nonempty = new ReadableStream({start(c){c.enqueue(new Uint8Array([1]));c.close();}});
 const r=await handler(req({body:nonempty,duplex:'half'}));
 assert.equal(r.status,400);assert.equal((await r.json()).status,'request_body');
 assert.equal(reads,1);
});
test('handler tells request failure from Telegram stages, filters unknown fields',async()=>{
 const log=[];
 const handler=createHandler(()=>token,async()=>({status:'unavailable',phase:'channel',reason:'api_400',extra:token}),s=>log.push(s));
 assert.deepEqual(await (await handler(req({headers:{}}))).json(),{status:'request_origin'});
 assert.deepEqual(await (await handler(req())).json(),{status:'unavailable',phase:'channel',reason:'api_400'});
 assert.ok(!JSON.stringify(log).includes(token));
});
