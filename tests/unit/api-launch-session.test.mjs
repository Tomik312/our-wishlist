import assert from 'node:assert/strict';
import test from 'node:test';
import { registerFixture } from './register-fixture.mjs';

// Exercise the real handler with a synthetic Supabase identity, locally signed
// fixture launch, in-memory tables and network disabled by the fixture.
for (const state of ['missing', 'expired']) {
  test(`${state} Telegram launch asks for a fresh launch, not a server retry`, async () => {
    const logs = [];
    const f = registerFixture({onError: (...args) => logs.push(args)});
    const res = state === 'missing'
      ? await f.call('test-phone', 1, {initData: ''})
      : await f.call('test-phone', 1, {}, {authDate: Math.floor(Date.now()/1000) - 25*3600});
    assert.equal(res.status, 403);
    assert.equal(res.data.code, 'telegram_reopen_required');
    assert.match(res.data.error, /Telegram/);
    assert.equal(res.headers.get('cache-control'), 'no-store');
    assert.equal(f.history.length, 0, 'must stop before application-table access');
    assert.deepEqual(logs, []);
  });
}

test('current launch succeeds without caching personalized data; genuine service failures remain errors', async () => {
  const logs = [];
  const f = registerFixture({onError: (...args) => logs.push(args)});
  const valid = await f.call('test-phone');
  assert.equal(valid.status, 200);
  assert.equal(valid.headers.get('cache-control'), 'no-store');
  f.before = () => ({message:'fixture-only detail'});
  const failed = await f.call('test-phone');
  assert.equal(failed.status, 500);
  assert.equal(failed.headers.get('cache-control'), 'no-store');
  assert.equal(failed.data.code, undefined);
  assert.deepEqual(logs, [['OurWishlist API request failed']]);
});

for (const [providerStatus, providerCode, expectedStatus] of [
  [401, undefined, 401], [400, 'bad_jwt', 401], [404, 'user_not_found', 401],
  [404, undefined, 503], [429, undefined, 503], [503, undefined, 503], [0, undefined, 503]
]) {
  test(`Auth provider ${providerStatus} (${providerCode ?? "no code"}) returns ${expectedStatus} before application access`, async () => {
    const logs = [];
    const f = registerFixture({onError: (...args) => logs.push(args), getUser: async () => ({
      data: {user:null}, error: {status:providerStatus, code:providerCode, message:'fixture-private-provider-message'}
    })});
    const res = await f.call('test-phone');
    assert.equal(res.status, expectedStatus);
    assert.equal(res.data.error.includes('fixture-private-provider-message'), false);
    assert.equal(f.history.length, 0);
    assert.equal(res.headers.get('cache-control'), 'no-store');
    assert.deepEqual(logs, expectedStatus === 503 ? [['OurWishlist Auth unavailable']] : []);
  });
}
