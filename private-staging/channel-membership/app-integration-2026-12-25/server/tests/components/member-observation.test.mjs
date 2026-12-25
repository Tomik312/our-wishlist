import test from 'node:test';
import assert from 'node:assert/strict';
import { createStagingMemberObserver } from '../../server/strict-app/member-observation.mjs';

const user = 312001, channel = -1000000031200;
const config = { channelId: channel, token: '123456789:invalid_offline_fixture_only' };
const member = (status, extra) => ({ status, user: { id: user, is_bot: false }, ...extra });
const response = result => ({ status: 200, json: async () => ({ ok: true, result }) });
const unavailable = { status: 'unavailable' };
const observe = (result, extraConfig) =>
  createStagingMemberObserver({ ...config, ...extraConfig }, async () => response(result))(user);

test('one POST to the fixed getChatMember endpoint with the configured channel and verified account only', async () => {
  const calls = [];
  const read = createStagingMemberObserver(config, async (url, opts) => {
    calls.push({url, opts});
    return response(member('member'));
  });
  assert.deepEqual(await read(user), {status:'member'});
  assert.equal(calls.length, 1);
  const [{url, opts}] = calls;
  assert.equal(url, 'https://api.telegram.org/bot' + config.token + '/getChatMember');
  assert.equal(opts.method, 'POST');
  assert.equal(opts.redirect, 'error');
  assert.equal(opts.cache, 'no-store');
  assert.deepEqual(JSON.parse(opts.body), {chat_id:channel, user_id:user});
  assert.equal(opts.signal instanceof AbortSignal, true);
});

test('reject invalid server config or actor without calling transport, including client-shaped input', async () => {
  let calls = 0;
  const fake = async () => { calls++; return response(member('member')); };
  for (const id of [null, 0, -1, 0.5, '312001', {user_id:user}, Number.MAX_SAFE_INTEGER+1])
    assert.deepEqual(await createStagingMemberObserver(config, fake)(id), unavailable);
  for (const override of [{token:''}, {token:'123456789:invalid/offline_token'}, {channelId:'@fixture'}, {channelId:0},
    {channelId:1}, {channelId:1.9}, {timeoutMs:0}, {timeoutMs:5001}, {timeoutMs:Infinity}])
    assert.deepEqual(await createStagingMemberObserver({...config,...override}, fake)(user), unavailable);
  assert.deepEqual(await createStagingMemberObserver(config, null)(user), unavailable);
  assert.equal(calls, 0);
});

test('only documented positive and negative statuses; no authority or grants in result', async () => {
  for (const status of ['creator','administrator','member'])
    assert.deepEqual(await observe(member(status)), {status:'member'});
  for (const status of ['left','kicked'])
    assert.deepEqual(await observe(member(status)), {status:'not_member'});
  assert.deepEqual(await observe(member('restricted', {is_member:true,until_date:0})), {status:'member'});
  assert.deepEqual(await observe(member('restricted', {is_member:false})), {status:'not_member'});
  for (const m of [member('restricted'),member('restricted', {is_member:1}),member('other'),null,
    {status:'member',user:{id:user}}, member('member', {user:{id:user+1,is_bot:false}}),
    member('member', {user:{id:user,is_bot:true}})])
    assert.deepEqual(await observe(m), unavailable);
});

test('member subscription expiration is bounded to its absolute second; expired/bad values never positive', async () => {
  const soon = Math.floor(Date.now()/1000) + 60;
  assert.deepEqual(await observe(member('member', {until_date:soon})), {status:'member',upstreamExpiryMs:soon*1000});
  for (const invalid of [-1,0,Math.floor(Date.now()/1000),null,'2700000001',3.2,Number.MAX_SAFE_INTEGER])
    assert.deepEqual(await observe(member('member', {until_date:invalid})), unavailable);
  // Restricted.until_date is the end of restrictions, not a subscription expiration.
  assert.deepEqual(await observe(member('restricted', {is_member:true,until_date:soon})), {status:'member'});
});

test('transport errors, non-200, API errors and invalid JSON fail closed without retries or raw detail', async () => {
  for (const fail of [
    ...[301,400,403,429,500,502,503].map(status => async () => ({status,json:async()=>{throw Error('must not parse');}})),
    async()=>({status:200,json:async()=>({ok:false,error_code:429,description:'sensitive fixture error'})}),
    async()=>({status:200,json:async()=>({ok:'true',result:member('member')})}),
    async()=>({status:200,json:async()=>{throw Error('sensitive fixture error');}}),
    async()=>{throw Error('sensitive fixture error');}
  ]) {
    let calls=0;
    const read=createStagingMemberObserver(config, async (...args)=>{ calls++; return fail(...args); });
    assert.deepEqual(await read(user), unavailable);
    assert.equal(calls,1);
  }
});

test('a short abort deadline covers both fetch and JSON consumption even when adapter ignores signal', async () => {
  for (const hangBody of [false,true]) {
    let calls=0, signal;
    const read=createStagingMemberObserver({...config,timeoutMs:15}, async (_url,opts)=>{
      calls++; signal=opts.signal;
      if (hangBody) return {status:200, json:()=>new Promise(()=>{})};
      return new Promise(()=>{});
    });
    assert.deepEqual(await read(user), unavailable);
    assert.equal(calls,1);
    assert.equal(signal.aborted,true);
  }
});
