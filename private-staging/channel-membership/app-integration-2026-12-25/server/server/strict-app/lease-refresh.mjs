// Source-only server use. No HTTP handler, environment read, default network,
// logging, room admission or client-controlled mode, scope, result or TTL.
import { createStagingMemberObserver } from './member-observation.mjs';

const MAX_RESERVATION_MS = 5_000;
const MAX_FRESHNESS_MS = 300_000;
const integer = n => Number.isSafeInteger(n);
const milliseconds = n => integer(n) && n > 0;
const uuid = value => typeof value === 'string' &&
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(value) &&
  value !== '00000000-0000-0000-0000-000000000000';
const unavailable = () => ({status:'unavailable'});

export function createStagingLeaseRefresher(config, dependencies = {}) {
  const { mode='off', channelId, token, generation, freshnessMs=MAX_FRESHNESS_MS, timeoutMs=2500 } = config ?? {};
  const {resolveAuthenticatedIdentity, reserve, complete, fetcher, now=Date.now, onVerifiedNegative} = dependencies;
  const configured = mode === 'required' && integer(channelId) && channelId < 0 && milliseconds(generation) &&
    milliseconds(freshnessMs) && freshnessMs <= MAX_FRESHNESS_MS &&
    milliseconds(timeoutMs) && timeoutMs <= MAX_RESERVATION_MS &&
    typeof token === 'string' && /^\d{5,16}:[A-Za-z0-9_-]{20,100}$/.test(token) &&
    [resolveAuthenticatedIdentity,reserve,complete,fetcher,now].every(fn => typeof fn === 'function');
  const observe = createStagingMemberObserver({channelId,token,timeoutMs},fetcher);

  return async function refresh(sessionCredential) {
    // A diagnostic state only: disabled does not establish room authorization.
    if (mode === 'off') return {status:'disabled'};
    if (!configured) return unavailable();

    try {
      // Adapter resolves opaque session credentials against current verified binding.
      // It must authenticate server-side, never accept claims from request JSON.
      const identity = await resolveAuthenticatedIdentity(sessionCredential);
      if (!uuid(identity?.sessionId) || !uuid(identity?.actorKey) ||
          !milliseconds(identity?.bindingVersion) || !milliseconds(identity?.telegramId)) return unavailable();
      const scope = Object.freeze({sessionId:identity.sessionId,actorKey:identity.actorKey,
        bindingVersion:identity.bindingVersion,channelId,generation,freshnessMs});
      const verifiedTelegramId = identity.telegramId; // ephemeral and only used for Telegram lookup

      // Each adapter call is its own short, server-only transaction. Both must
      // verify current mode/policy/identity as well as subject-specific CAS state.
      const ticket = await reserve(scope,MAX_RESERVATION_MS);
      if (!uuid(ticket?.id) || !milliseconds(ticket.startedAtMs) || !milliseconds(ticket.deadlineAtMs) ||
          ticket.deadlineAtMs <= ticket.startedAtMs ||
          ticket.deadlineAtMs-ticket.startedAtMs > MAX_RESERVATION_MS ||
          !milliseconds(ticket.startedAtMs + freshnessMs)) return unavailable();

      const reserved = Object.freeze({id:ticket.id,startedAtMs:ticket.startedAtMs,deadlineAtMs:ticket.deadlineAtMs});
      const withinReservation = stamp => milliseconds(stamp) && reserved.startedAtMs <= stamp && stamp < reserved.deadlineAtMs;
      const raw = withinReservation(now()) ? await observe(verifiedTelegramId) : unavailable();
      // The caller may conservatively suppress fallback on a verified negative,
      // including a negative whose reservation or SQL completion lost its race.
      // No raw ID or details are passed to this optional server-local signal.
      if(raw.status==='not_member'&&typeof onVerifiedNegative==='function')onVerifiedNegative();
      const observedAt = now();
      // Do not turn a late/malformed/expired result into a new lease.
      const validExpiry = raw.upstreamExpiryMs === undefined ||
        (milliseconds(raw.upstreamExpiryMs) && raw.upstreamExpiryMs > observedAt);
      const maximumUntilMs = Math.min(reserved.startedAtMs+freshnessMs,raw.upstreamExpiryMs??Infinity);
      const observation = withinReservation(observedAt) ? (
        raw.status === 'member' && validExpiry && maximumUntilMs > observedAt
          ? (raw.upstreamExpiryMs === undefined ? {status:'member'} :
            {status:'member',upstreamExpiryMs:raw.upstreamExpiryMs})
          : (raw.status === 'not_member' ? {status:'not_member'} : unavailable())
      ) : unavailable();

      // Matching negative explicitly clears the lease; unavailable never grants or
      // extends it (DB may keep only its previous still-current expiry). Both
      // consume only this reservation, never a more recent one.
      const result = await complete(scope,reserved,observation);
      if (result?.applied !== true) return unavailable();
      if (observation.status === 'unavailable') return unavailable();
      if (observation.status === 'not_member') {
        return result.leaseUntilMs === null ? {status:'not_member'} : unavailable();
      }
      const completedAt = now();
      if (!withinReservation(completedAt) || !milliseconds(result.leaseUntilMs) ||
          result.leaseUntilMs <= completedAt || result.leaseUntilMs > maximumUntilMs) return unavailable();
      // A coarse observation for UI only. Data paths must check DB lease + their
      // own independent permissions at the point of use; never trust this result.
      return {status:'member',expiresAtMs:result.leaseUntilMs};
    } catch {
      return unavailable(); // No raw exception, credential, token or account ID.
    }
  };
}
