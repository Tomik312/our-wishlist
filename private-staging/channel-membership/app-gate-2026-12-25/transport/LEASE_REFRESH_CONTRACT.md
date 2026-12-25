# Channel membership refresh — isolated source-only contract

No install, migration, network, deployment, actual authentication or application admission. This module is not a route. Existing diagnostics and source-only SQL lab remain independent. Deliberately do not use the code on real users or connect production credentials.

## Server boundary and invocation

The composition root on a future explicitly approved isolated server constructs `createStagingLeaseRefresher(config, dependencies)` once from **trusted** deployment policy, never direct request fields. Mode defaults to off. Required mode pins the negative numeric channel, positive monotonic policy generation, staging bot token, 1–300000 ms freshness cap (default 300000), and 1–5000 ms Telegram timeout (default 2500). Telegram fetch is explicitly injected: never log URLs or request/response bodies or error objects, including in framework/proxy/telemetry layers. The observation module sends exactly one fixed getChatMember request, no retries.

Call `refresh(opaqueAuthenticatedSessionCredential)`. No client-provided Telegram ID, channel, expiry, member result, actor ID, or policy. `resolveAuthenticatedIdentity` must authenticate the credential, check current private mapping and verify the external account's *numeric* Telegram ID in server-side auth. Return null if unverified. Successful binding is:

    { sessionId: canonical lowercase UUID, actorKey: private account UUID,
      bindingVersion: positive safe integer, telegramId: positive safe integer }

A version must monotonically advance across rebinding/deactivation/reactivation. All sessions of one verified account share the actor. No client chooses these values. The ephemeral numeric identity only reaches the existing observation adapter, not SQL scope, outward result or logs. Resolve once; separately check the **same current binding** in *both* SQL transactions.

## Required trusted storage adapter

Both callbacks are private backend-only RPC abstractions; neither is callable by browser role. Each invocation is a short transaction with bounded database and transport timeouts. Never hold a lock across the Telegram lookup. Database clock is authoritative; broker's current clock must also be sane (excessive drift denies a positive UI result). Times are integer Unix milliseconds. SQL stores policy, identity binding and leases privately and independently of ordinary room membership.

    scope = { sessionId, actorKey, bindingVersion, channelId, generation, freshnessMs }
    reserve(scope, timeoutMs) -> { id, startedAtMs, deadlineAtMs } | null
    complete(scope, ticket, { status, upstreamExpiryMs? }) ->
      { applied: boolean, leaseUntilMs: integer|null }

- **reserve:** reverify required mode, pinned channel, monotonic generation, freshness config (never trust an arbitrary requested cap), current session->actor mapping and version. Atomically claim a unique one-shot ticket per actor/channel/generation with DB-clock start and deadline of at most 5s. Do not extend or create any lease. Disallow parallel in-flight tickets even across different sessions of same actor. Superseded/expired ticket is fenced; null means no lookup, generic unavailable.
- **complete:** same mode, scope, current binding, exact one-shot ticket, generation and timestamps, atomically in one transaction. If no match, return applied=false without mutating. Positive may issue lease only before deadline, until `min(reserved DB start + configured cap, trusted upstream expiry if any)`, strictly after DB now, with cap ≤300s. Matching verified negative explicitly revokes lease across all sessions. Unknown/transient may **only** retain the preexisting unexpired current-generation lease unchanged; no initial lease, no extension, no stale positive. Expired prior lease cannot authorize any access. Consume exactly the matching ticket; older replies must never affect a newer one. A trusted revocation fences active tickets and leases; policy changes advance generation.
- `applied=true` means matching current ticket consumed; not necessarily granted. For rejected/expired observations, report actual retained expiry only if an independently valid preexisting lease was preserved, otherwise null. For explicit negative, return null. An adapter failure never causes blind retry, new grant or unconditional revocation: newer tickets could already exist.
- Existing native SQL fixture is not a drop-in transport implementation: its earlier RPC signatures and returns are different and its actor/session binding is synthetic. Adapt and verify the real CAS return protocol and version guard in a separate approved phase; do not apply the lab to Supabase.

## Result contract (diagnostic UI only)

`{status:'disabled'|'unavailable'|'not_member'}` or `{status:'member',expiresAtMs}`. No identity, ticket, token or upstream body. Disabled is a reported configuration state, not permission to bypass room authorization. Unavailable includes transient/DB/invalid binding/expired/malformed/superseded conditions. Unavailable does not expose a retained old lease; a legitimate data request must independently verify directly in authoritative storage. Positive status means a confirmed matching DB write within the deadline, bounded expiry, not a room or data permission. Every subsequent REST/RPC/Edge/event path needs its own authoritative current-policy + current-binding + lease + normal room authorization. Client cache is never a guard.

## Evidence and known limits

The tests use only mocked identity, in-memory CAS callback, fixed fake bot token and injected fake transport, with no network. Run `node --test private-staging/channel-membership/lease-refresh.test.mjs`. They cover default-off, invalid scope, one-shot ordering, exact bound identity, negative/unknown/expiry, TTL from reservation start, malformed and stale CAS, concurrency and no raw identity/ticket in the coarse outward result. Native SQL tests separately prove selected synthetic transaction behavior; no end-to-end live database, Telegram, mobile or access-control coverage is claimed. Do not wire into a deployed handler until service-only ACLs, authentication, callback return types, server/request limits, clock handling, cleanup, rate limits and authorization of every data path are independently demonstrated.
