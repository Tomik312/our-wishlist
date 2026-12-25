import { test } from 'node:test';
import assert from 'node:assert/strict';
import { reserveProbe, finishProbe, invalidateLease, hasFreshObservation } from './lease-model.mjs';

// A server-owned row per Telegram account, channel and policy generation.
// Time constants are fixtures, not a deployment decision.
const scope = { telegramId: 2200000000042, channelId: -1000000000042, generation: 1 };
const initial = () => ({ ...scope, sequence: 0, pending: null, lease: null });
const reserve = (row, now) => reserveProbe(row, now, 10);
const finish = (row, ticket, result, now, expiresAtMs) => finishProbe(row, ticket, result, now, 60, expiresAtMs);
const fresh = (row, now, identity = scope) => hasFreshObservation(row, identity, now);

test('new account, denied results and unavailable service cannot create a lease', () => {
  assert.equal(fresh(initial(), 100), false);
  for (const result of ['not_member', 'unavailable', 'disabled', 'unexpected']) {
    const { row, ticket } = reserve(initial(), 100);
    assert.ok(ticket);
    assert.equal(fresh(finish(row, ticket, result, 101), 101), false);
  }
});

test('positive lease is scoped and expires at start-time TTL, not receipt-time TTL', () => {
  const { row, ticket } = reserve(initial(), 100);
  const granted = finish(row, ticket, 'member', 108);
  assert.equal(fresh(granted, 108), true);
  assert.equal(fresh(granted, 159), true);
  assert.equal(fresh(granted, 160), false);
  assert.equal(fresh(granted, 99), false);
  assert.equal(fresh(granted, 108, { ...scope, telegramId: scope.telegramId + 1 }), false);
  assert.equal(fresh(granted, 108, { ...scope, channelId: scope.channelId - 1 }), false);
  assert.equal(fresh(granted, 108, { ...scope, generation: scope.generation + 1 }), false);
});

test('known membership expiry can only shorten the freshness window', () => {
  const { row, ticket } = reserve(initial(), 100);
  const short = finish(row, ticket, 'member', 105, 120);
  assert.equal(fresh(short, 119), true);
  assert.equal(fresh(short, 120), false);
  for (const expiry of [105, 99, NaN, '500']) {
    assert.equal(fresh(finish(row, ticket, 'member', 105, expiry), 105), false);
  }
});

test('a second device cannot start a second request while a reservation is live', () => {
  const a = reserve(initial(), 100);
  assert.ok(a.ticket);
  const b = reserve(a.row, 105);
  assert.equal(b.ticket, null);
  assert.equal(b.row, a.row);
});

test('late positive response after timeout and a newer left result cannot re-open access', () => {
  const a = reserve(initial(), 100);
  const b = reserve(a.row, 111);
  assert.ok(b.ticket);
  assert.notEqual(a.ticket.sequence, b.ticket.sequence);
  const denied = finish(b.row, b.ticket, 'not_member', 112);
  assert.equal(fresh(denied, 112), false);
  assert.equal(fresh(finish(denied, a.ticket, 'member', 113), 113), false);
  // Even without B, a result arriving at/after the reservation deadline is stale.
  assert.equal(fresh(finish(a.row, a.ticket, 'member', 110), 110), false);
});

test('confirmed revocation clears a live lease and fences an in-flight reply for all devices', () => {
  const a = reserve(initial(), 100);
  const granted = finish(a.row, a.ticket, 'member', 101);
  assert.equal(fresh(granted, 103), true);
  const b = reserve(granted, 103);
  const revoked = invalidateLease(b.row);
  assert.equal(fresh(revoked, 104), false);
  assert.equal(fresh(finish(revoked, b.ticket, 'member', 105), 105), false);
  const c = reserve(revoked, 105);
  const rechecked = finish(c.row, c.ticket, 'member', 106);
  assert.equal(fresh(rechecked, 106), true);
  // An old positive receipt cannot extend a completed lease a second time.
  assert.equal(finish(rechecked, c.ticket, 'member', 107), rechecked);
});

test('old policy receipts cannot grant against a new channel configuration', () => {
  const old = reserve(initial(), 100);
  const newPolicy = reserve({ ...initial(), generation: 2 }, 100);
  assert.ok(old.ticket); assert.ok(newPolicy.ticket);
  const forgedByMixingScopes = finish(newPolicy.row, old.ticket, 'member', 101);
  assert.equal(fresh(forgedByMixingScopes, 101, { ...scope, generation: 2 }), false);
  assert.equal(fresh(finish(newPolicy.row, newPolicy.ticket, 'member', 101), 101, { ...scope, generation: 2 }), true);
  assert.equal(forgedByMixingScopes, newPolicy.row);
});

test('strict refresh failure removes previous lease rather than renewing it', () => {
  const a = reserve(initial(), 100);
  const allowed = finish(a.row, a.ticket, 'member', 101);
  assert.equal(fresh(allowed, 102), true);
  const b = reserve(allowed, 103);
  const unavailable = finish(b.row, b.ticket, 'unavailable', 104);
  assert.equal(fresh(unavailable, 104), false);
});

test('malformed scope or persisted times must fail closed even in the fixture model', () => {
  const broken = { ...initial(), telegramId: Number.MAX_SAFE_INTEGER + 1 };
  assert.equal(reserve(broken, 100).ticket, null);
  assert.equal(fresh({ ...broken, lease: { observedFromMs: 100, untilMs: 160 } }, 101,
    { ...scope, telegramId: broken.telegramId }), false);
  const invalidLease = { ...initial(), lease: { observedFromMs: '100', untilMs: '160' } };
  assert.equal(fresh(invalidLease, 101), false);
});
