// Offline reference model of a STRICT channel policy, never a production access gate.
// A real server must keep the row private and apply transitions atomically on storage.
// Inputs (including clock and identity) are server-verified. No SQL, network or auth.
const ms = n => Number.isSafeInteger(n) && n >= 0;
const validScope = value => !!value && ms(value.telegramId) && value.telegramId > 0 &&
  Number.isSafeInteger(value.channelId) && value.channelId < 0 && ms(value.generation) && value.generation > 0;
const sameScope = (a, b) => validScope(a) && validScope(b) && a.telegramId === b.telegramId &&
  a.channelId === b.channelId && a.generation === b.generation;

// One reservation per account/policy, not per WebView. A bounded deadline permits
// recovery if a worker crashes. Never hold a database lock during the Telegram request.
export function reserveProbe(row, nowMs, timeoutMs) {
  if (!validScope(row) || !ms(row.sequence) || !ms(nowMs) || !ms(timeoutMs) || timeoutMs === 0 || !ms(nowMs + timeoutMs) ||
      !ms(row.sequence + 1) || (row.pending && nowMs < row.pending.deadlineAtMs)) {
    return { row, ticket: null };
  }
  const ticket = { telegramId: row.telegramId, channelId: row.channelId, generation: row.generation,
    sequence: row.sequence + 1, startedAtMs: nowMs, deadlineAtMs: nowMs + timeoutMs };
  return { row: { ...row, sequence: ticket.sequence, pending: ticket }, ticket };
}

// Apply only the currently reserved observation to the CURRENT row, i.e. inside the
// same compare-and-set/transaction as its write. A timeout/revoke fences old replies.
export function finishProbe(row, ticket, observation, nowMs, freshnessMs, upstreamExpiryMs) {
  const active = row.pending;
  if (!sameScope(row, ticket) || !active || active.sequence !== ticket.sequence ||
      active.startedAtMs !== ticket.startedAtMs || active.deadlineAtMs !== ticket.deadlineAtMs ||
      !ms(nowMs) || nowMs < active.startedAtMs) return row;
  let lease = null;
  if (observation === 'member' && nowMs < active.deadlineAtMs && ms(freshnessMs) && freshnessMs > 0 &&
      ms(active.startedAtMs + freshnessMs) && (upstreamExpiryMs === undefined || ms(upstreamExpiryMs))) {
    const untilMs = Math.min(active.startedAtMs + freshnessMs, upstreamExpiryMs ?? Infinity);
    if (nowMs < untilMs) lease = { observedFromMs: active.startedAtMs, untilMs };
  }
  return { ...row, pending: null, lease };
}

// A trusted invalidation (e.g. observed leave) affects all verified sessions of the
// account in this generation; it consumes the pending reservation, not the user's wishes.
export function invalidateLease(row) {
  return { ...row, pending: null, lease: null };
}

// A fresh observation alone never authorizes data access. Production must separately
// enforce verified Supabase session binding and ordinary room membership everywhere.
export function hasFreshObservation(row, scope, nowMs) {
  return !!(sameScope(row, scope) && row.lease && ms(nowMs) && ms(row.lease.observedFromMs) && ms(row.lease.untilMs) &&
    nowMs >= row.lease.observedFromMs && nowMs < row.lease.untilMs);
}
