import { test } from 'node:test';
import assert from 'node:assert/strict';
import { probeChannelMembership as probe } from '../../server/strict-app/probe.mjs';

// Synthetic IDs. Only the server should supply policy and verifiedUserId.
const channelId = -1000000000042, verifiedUserId = 2200000000042;
const required = { mode: 'required', channelId };
const user = { id: verifiedUserId, is_bot: false };
const reply = (status, extra) => ({ status: 200, body: { ok: true, result: { status, user, ...extra } } });

for (const [status, extra, expected] of [
  ['creator', {}, 'member'], ['administrator', {}, 'member'], ['member', {}, 'member'],
  ['restricted', { is_member: true }, 'member'], ['restricted', { is_member: false }, 'not_member'],
  ['left', {}, 'not_member'], ['kicked', {}, 'not_member'],
  ['restricted', {}, 'unavailable'], ['restricted', { is_member: 'true' }, 'unavailable'],
  ['future-status', {}, 'unavailable'], ['member', { user: { ...user, id: verifiedUserId + 1 } }, 'unavailable'],
  ['left', { user: { ...user, id: verifiedUserId + 1 } }, 'unavailable'],
  ['member', { user: { ...user, id: String(verifiedUserId) } }, 'unavailable'],
  ['member', { user: { ...user, is_bot: true } }, 'unavailable']
]) test(`classifies ${status} ${JSON.stringify(extra)} as ${expected}`, async () => {
  let calls = 0;
  const actual = await probe(required, verifiedUserId, async (params, signal) => {
    calls++;
    assert.deepEqual(params, { chat_id: channelId, user_id: verifiedUserId });
    assert.ok(signal instanceof AbortSignal);
    return reply(status, extra);
  });
  assert.equal(calls, 1);
  assert.equal(actual, expected);
});

test('disabled, invalid policy and unverified IDs never call transport', async () => {
  let calls = 0;
  const get = () => { calls++; return reply('member'); };
  assert.equal(await probe({ mode: 'off' }, undefined, get), 'disabled');
  for (const [policy, id] of [[undefined, verifiedUserId], [{ mode: 'typo', channelId }, verifiedUserId],
    [{ mode: 'required' }, verifiedUserId], [{ ...required, channelId: 123 }, verifiedUserId],
    [{ ...required, channelId: '@alias' }, verifiedUserId], [required, undefined], [required, 0],
    [required, Number.MAX_SAFE_INTEGER + 1], [required, String(verifiedUserId)]]) {
    assert.equal(await probe(policy, id, get), 'unavailable');
  }
  assert.equal(calls, 0);
});

test('HTTP, API, malformed and transport failures are not negative membership results; never retry internally', async () => {
  for (const payload of [null, {}, ...[401, 403, 429, 500].map(status => ({ ...reply('member'), status })),
    { status: 200, body: { ok: false, description: 'private upstream detail' } },
    { status: 200, body: { ok: 'true', result: { status: 'member', user } } }, { status: 200, body: { ok: true } }]) {
    let calls = 0;
    assert.equal(await probe(required, verifiedUserId, () => { calls++; return payload; }), 'unavailable');
    assert.equal(calls, 1);
  }
  assert.equal(await probe(required, verifiedUserId, () => { throw Error('private upstream detail'); }), 'unavailable');
});

test('a hanging lookup times out, is aborted and cannot later yield a positive observation', { timeout: 1500 }, async () => {
  let signal, finish;
  const result = await probe(required, verifiedUserId, (_, s) => {
    signal = s; return new Promise(resolve => { finish = resolve; });
  }, 20);
  assert.equal(result, 'unavailable'); assert.equal(signal.aborted, true);
  finish(reply('member'));
});

test('stale or malformed optional subscription expiry yields no positive observation', async () => {
  for (const until_date of [42, 'tomorrow', null]) {
    assert.equal(await probe(required, verifiedUserId, () => reply('member', { until_date })), 'unavailable');
  }
  assert.equal(await probe(required, verifiedUserId, () => reply('member', { until_date: Math.floor(Date.now() / 1000) + 60 })), 'member');
});
