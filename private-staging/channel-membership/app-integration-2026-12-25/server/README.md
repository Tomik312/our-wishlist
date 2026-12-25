# Strict app channel check — isolated Staging source only

The package is additive to the already protected Vercel diagnostic project. Copy `api/strict-app/channel.mjs`, `server/strict-app/`, and tests into the reviewed Staging tree. Existing owner/OIDC and channel-pilot routes are unaffected. This is not a Supabase Edge deployment; the isolated project's previously absent legacy Edge API remains absent. **Do not deploy to production or point this at another Supabase project.** No database migrations or Vercel config changes are included here.

## Configuration and trust

- Exact canonical frontend origin and Vercel project ID are pinned. The existing `OWL_STAGE_PROTECTION_VERIFIED=1` is an operational deployment precondition, not user authentication. Ensure actual access protection stays active for all paths; no public previews or bypass cookies handed to ordinary clients.
- Exact isolated Supabase URL and public publishable key are pinned (non-secret). `OWL_STAGING_PUBLISHABLE_KEY` is optional, if supplied it must exactly match. Existing secret env keys `OWL_STAGING_TEST_BOT_TOKEN`, `OWL_STAGING_SERVICE_KEY`, `OWL_PROOF_CLIENT_ID` remain untouched; bot token prefix must match configured ID, and ID must be the same app bot whose prior readiness was verified.
- Mode defaults locked (all protected use denied). Required mode needs explicit `OWL_STRICT_STAGE_MODE=required`, pinned negative numeric `OWL_STRICT_STAGE_CHANNEL_ID`, positive `OWL_STRICT_STAGE_GENERATION`, `OWL_STRICT_STAGE_FRESHNESS_MS` default 300000 (max 300000). Values must match trusted DB policy exactly; SQL CAS also checks this. A locked or missing mode denies without calling Auth, SQL or Telegram. This is intentionally not legacy feature-off compatibility. Scoped SQL status rejects any mismatch of required generation, channel or freshness under current policy.
- Runtime verifies exact client bearer by the **official Auth user endpoint** on this exact Stage using only public apikey + caller bearer (not service bearer). Only *after* Auth returns 200, claims of that same accepted token are parsed; then the previously reviewed helper verifies issuer, aud/role, anonymous identity, session UUID, expiration, and same returned UID. This is an HTTP adapter to the helper's getClaims/getUser interface, not use of the Supabase SDK. Current session validity and binding are also required atomically by the trusted SQL routines. It never trusts app/user metadata or body identity.
- HMAC launch proof uses the pinned test bot token, numeric ID and receipt digest from the independently reviewed helper. Raw launch/bearer or ID must never enter logs, responses, telemetry, stored request bodies or URLs. The service key is private to the allowlisted RPC adapter; no forwarding it to the browser or Auth check.

## Wire

Same-origin POST `/api/strict-app/channel`; Authorization Bearer of current anonymous Stage session, Content-Type application/json, exact body:

    {"action":"channel_check","initData":"<signed Telegram launch data>"}

No CORS cross-origin, other URL/method, extra field or legacy actions. If Fetch Metadata is present it must be same-origin. Origin is an additional browser guard, NOT auth. `channel_status` uses identical input/auth/bind requirements with authoritative status only, no bot lookup/lease write. UI uses check sparingly (startup/explicit retry/authorized visibility changes).

Outward response is only `{status:'unavailable'|'not_member',serverTimeMs}` or `{status:'member',expiresAtMs,serverTimeMs}`; integer Unix ms. Unavailable includes config, authentication/transport/etc failure (503 or generic 4xx), no need to reset anon identity. Do not equate transport trouble with expired session or absent subscription. The response is private/no-store and not a data authorization. Client must clear stale protected UI; data API guards remain authoritative independently.

Check: verified Auth + launch, scoped service status verifies current lease/policy (unbound/locked/mismatch returns unavailable), private bind ensures same current UID+sid+numeric launch identity, then exactly the single reviewed lease refresher invokes service reserve + one Telegram getChatMember + service finish. Positive upstream cap includes known membership expiry, current JWT expiry and 24h launch deadline; final status reverified after CAS, positive expiry min of both the committed and current DB state and credential bounds. On unavailable observation/cooldown the route may display only a previously confirmed, still-current authoritative lease after the exact identity bind and a second scoped SQL status. This fallback requires two positive status observations with after deadline no later than before deadline; min original/after/credential expiry, strictly future. Initial unknown, later/new deadline, expiry, generation mismatch, revoked binding or explicit verified negative denies. An unavailable observation never issues or extends any lease. Even if a negative CAS is lost, the server-local verified-negative signal suppresses fallback. Negative status requires current matched CAS and negative DB status. Both service and Telegram requests have short bounded deadlines, no redirects and no internal retry.

Calls fixed service-only RPC names:

- owl_app_gate_status(p_uid,p_session_id,p_channel_id,p_generation,p_freshness_ms)
- owl_app_gate_bind(p_uid,p_session_id,p_telegram_id,p_receipt_digest,p_auth_date)
- owl_app_gate_reserve(p_session_id,p_actor_key,p_binding_version,p_channel_id,p_generation,p_freshness_ms,p_timeout_ms)
- owl_app_gate_finish(p_session_id,p_actor_key,p_binding_version,p_channel_id,p_generation,p_freshness_ms,p_ticket_id,p_started_at_ms,p_deadline_at_ms,p_outcome,p_upstream_expiry_ms)

The callback return fields/types must match reviewed identity SQL. All transaction-level policy/current-auth/receipt/actor/lease/CAS and rate checks are owned by SQL and independently necessary; the JS route does not authorize ordinary room data. Before hosted verification, verify RPC ACL/correct mode/config, no public data path, no old ungated Realtime subscriptions or Presence, and probe rate limits. Platform logs/telemetry must not capture request headers or bodies.

## Privileged paths deliberately closed

No service-role insert/mirror/register of profiles or memberships, active-room or profiles reads, support/notify, Telegram message sending, webhook modification or legacy Edge deployment. These actions must remain unavailable until each is moved into independently tested atomic gate + ordinary room authorization SQL/RPC (or another separately reviewed mechanism). No check-then-service-role access. Existing client features dependent on these actions are unsupported in this strict slice; do not claim feature parity or full end-to-end gate enforcement until actual catalog, direct data/RPC, frontend, old client/socket and real authorized Mini App evidence proves it.

## Local verification

`node --test tests/channel-handler.test.mjs` uses synthetic signed launches, fake Auth response, fake service RPC and fake Telegram responses. The published staging publishable key is non-secret, used only inside mocked requests, no network. Fake JWT signature isn't a real auth proof; fake Auth response is test dependency, actual code demands a real Auth server 200 before accepting claims. Tests cover ordering, scope, auth errors, proof error, mode, closed legacy actions, CAS loss, negative/transient, response minimization JWT/proof deadline bounds, transient/cooldown old-lease fallback with no new/longer grant, stale generation and negative CAS-loss suppression. Existing modules' tests remain separate. No hosted endpoint, real token, real data or physical phone verified by this package.

References: [Supabase getUser](https://supabase.com/docs/reference/javascript/auth-getuser), [JWTs / Auth user REST verification](https://supabase.com/docs/guides/auth/jwts), [Telegram Mini App HMAC validation](https://core.telegram.org/bots/webapps#validating-data-received-via-the-mini-app).
