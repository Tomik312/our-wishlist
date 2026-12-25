import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkTestBotChannel } from './bot-readiness.mjs';

const token = '100001:' + 'X'.repeat(35);
const opts = { token, expectedBot: 'test_fixture_bot', channel: '@fixture_channel' };
const id = -1001234567890, botId = 100001;
const bot = { id: botId, username:'test_fixture_bot', is_bot:true };
const channel = { id, username:'fixture_channel', type:'channel' };
const member = { status:'administrator', user:bot, can_manage_chat:true, can_post_messages:false, can_delete_messages:false, can_promote_members:false, can_restrict_members:false };
const response = result => ({ status:200, json:async()=>({ok:true,result}) });
function fake(overrides = {}) {
  const calls = [];
  const values = { getMe:bot, getChat:channel, getChatMember:member, ...overrides };
  const fetcher = async (url, init) => {
    const method = new URL(url).pathname.split('/').at(-1);
    calls.push({method, body:JSON.parse(init.body), redirect:init.redirect});
    assert.equal(new URL(url).origin,'https://api.telegram.org');
    assert.equal(init.method,'POST');
    assert.equal(init.redirect,'error');
    return response(values[method]);
  };
  return {calls,fetcher};
}
test('checks exactly the test bot, intended channel and own membership', async()=>{
  const {calls,fetcher} = fake();
  assert.deepEqual(await checkTestBotChannel(opts,fetcher),{status:'ready',channelId:id});
  assert.deepEqual(calls.map(x=>[x.method,x.body]),[['getMe',{}],['getChat',{chat_id:'@fixture_channel'}],['getChatMember',{chat_id:id,user_id:botId}]]);
});
test('missing config fails without any request', async()=>{
  const {calls,fetcher} = fake();
  assert.deepEqual(await checkTestBotChannel({...opts,token:''},fetcher),{status:'not_configured'});
  assert.equal(calls.length,0);
});
test('different bot never reaches channel', async()=>{
  const {calls,fetcher} = fake({getMe:{...bot,username:'another_bot'}});
  assert.deepEqual(await checkTestBotChannel(opts,fetcher),{status:'wrong_bot'});
  assert.equal(calls.length,1);
});
test('wrong channel or type never requests membership', async()=>{
  for (const bad of [{...channel,username:'other'},{...channel,type:'supergroup'},{...channel,id:123}]) {
    const {calls,fetcher} = fake({getChat:bad});
    assert.deepEqual(await checkTestBotChannel(opts,fetcher),{status:'wrong_channel'});
    assert.equal(calls.length,2);
  }
});
test('non-admin and wrong member cannot pass', async()=>{
  for(const [m,want] of [[{...member,status:'member'},'not_admin'],[{...member,user:{...bot,id:3}},'unavailable']]){
    const result=await checkTestBotChannel(opts,fake({getChatMember:m}).fetcher);
    assert.equal(result.status,want);
    if(want==='unavailable') assert.deepEqual(result,{status:'unavailable',phase:'rights',reason:'malformed'});
  }
});
test('all additional admin capabilities including unknown ones must be disabled',async()=>{
  for(const field of ['can_post_messages','can_delete_messages','can_promote_members','can_restrict_members','can_invite_users','can_change_info','can_manage_direct_messages','can_manage_video_chats','can_future_capability']){
    assert.deepEqual(await checkTestBotChannel(opts,fake({getChatMember:{...member,[field]:true}}).fetcher),{status:'excess_permissions'});
  }
});
test('Telegram errors never return response text or token',async()=>{
  for (const fetcher of [async()=>{throw new Error(token)},async()=>({status:429,json:async()=>({description:token})}),async()=>({status:200,json:async()=>({ok:false,description:token})})]){
    const result = await checkTestBotChannel(opts,fetcher);
    assert.equal(result.status,'unavailable');
    assert.equal(result.phase,'bot');
    assert.ok(!JSON.stringify(result).includes(token));
  }
});
