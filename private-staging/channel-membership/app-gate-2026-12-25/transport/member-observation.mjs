// Source-only server adapter: no HTTP handler, environment reads or default network
// transport. Construct it from trusted deployment configuration, never request JSON.
// The caller must bind the authenticated account to its numeric Telegram ID first.
import { probeChannelMembership } from './probe.mjs';

export function createStagingMemberObserver(config, fetcher) {
  const {channelId, token, timeoutMs = 2500} = config ?? {};
  const configured = Number.isSafeInteger(channelId) && channelId < 0 &&
    typeof token === 'string' && /^\d{5,16}:[A-Za-z0-9_-]{20,100}$/.test(token) &&
    Number.isInteger(timeoutMs) && timeoutMs > 0 && timeoutMs <= 5000 && typeof fetcher === 'function';

  return async function observe(verifiedTelegramUserId) {
    const unavailable = {status:'unavailable'};
    if (!configured) return unavailable;
    let upstreamExpiryMs;
    const started = performance.now();
    const status = await probeChannelMembership({mode:'required', channelId}, verifiedTelegramUserId, async (params, signal) => {
      const res = await fetcher('https://api.telegram.org/bot'+token+'/getChatMember', {
        method:'POST', headers:{'content-type':'application/json'}, body:JSON.stringify(params),
        redirect:'error', cache:'no-store', signal
      });
      if (res?.status !== 200 || signal.aborted) {
        // Release an unread error body. No parsing/logging/retries of Telegram errors.
        if (typeof res?.body?.cancel === 'function') void res.body.cancel().catch(()=>{});
        return null;
      }
      const body = await res.json();
      const entry = body?.result;
      if (body?.ok === true && entry?.status === 'member' && entry.until_date !== undefined) {
        const seconds = entry.until_date;
        if (!Number.isSafeInteger(seconds) || seconds <= 0 || !Number.isSafeInteger(seconds * 1000)) return null;
        upstreamExpiryMs = seconds * 1000;
      }
      return {status:200,body};
    }, timeoutMs);

    // Reject late responses even if the event loop could not fire its timer on time.
    if (performance.now() - started >= timeoutMs ||
        (upstreamExpiryMs !== undefined && Date.now() >= upstreamExpiryMs)) return unavailable;
    if (status === 'not_member') return {status};
    if (status !== 'member') return unavailable;
    // No lease is issued here. The storage layer caps its own TTL from the start
    // of reservation and separately verifies current identity, policy and ticket.
    return upstreamExpiryMs === undefined ? {status} : {status,upstreamExpiryMs};
  };
}
