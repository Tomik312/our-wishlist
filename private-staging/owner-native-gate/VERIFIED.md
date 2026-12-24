# Local-only evidence

Base: `04ff47848158f25b0ddafa44a911f5666cd361d6`, staging/launch-readiness-2026-12-24. No hosted database changes, no access grant, no panel publication or delivery.

- Native PostgreSQL 17.12 Debian: **101/101** checks. Proof SHA-256 verified against prior source; only fixture fingerprint substituted. Exact native-session lock, wrong user/second session, opaque subject, independent v4 actor, role ACL denial, approved fresh proof only, duplicate/race, replaced generation, active/confirmed expiry, provider/account/identity drift, revoked/deleted sessions. Test ran on a temporary isolated loopback cluster and stopped it.
- Node **7/7** test groups, including parameterized adversarial cases. Synthetic RSA-signed bearer with signature verification at the Auth mock; no real service request. Backend-only trust boundary, strict input, wrong/missing configuration, cross-site, correct/incorrect OAuth AMR, JWT/session/identity manipulation, redirects, failures, expired responses, service-only RPC contract.
- Source only, future deployment preflight remains mandatory. No assertion about real hosted PostgreSQL capabilities, actual JWT shape, Telegram browser or physical-phone operation. Existing proof success is account-control evidence, not owner enrollment. The two diagnostics never grant `draft.access`.
