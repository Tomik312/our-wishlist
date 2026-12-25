# Live Staging pilot result — 25 December 2026

**PASS — explicitly authorized, isolated diagnostic only, not application rollout.**

- 08:16:33 UTC: Telegram signed profile validated, subscribed test slot returned `member`, and the protected server returned the synthetic literal `OWL-STAGING-ONLY`. Confirmed by the operator and fixed server log.
- 08:16:58 UTC: distinct, unsubscribed test slot returned `not_member`; no synthetic marker. Confirmed by the operator and fixed server log.
- Read-only database aggregate at 08:17 UTC: 2 occupied test slots, 2 distinct HMAC tags, 0 pending challenges. No raw ID, profile, JWT, or tag values recorded in this report.
- Exact deployed source revision: `c3afef012e7db0288633f36bdd56bdd98a58e3d1`; 61 synthetic tests pass, 35/35 deployment source files match, nine functions, 48/48 unauthenticated requests denied across three aliases. Vercel Authentication remains enabled on all deployments. Prior proof and diagnostic routes preserved.
- The previous live `id_type` denial revealed a non-number signed profile ID; the validator accepts only a safe positive integer or literal canonical positive decimal string from the independently authenticated explicit `id` claim, never `sub`.

The one-hour test expires at 08:58:28 UTC. A one-time cleanup is scheduled for 09:01 UTC to clear challenge/hash/tag data if idle. Until cleanup, the tags are temporary and restricted; no application authority or room data was ever available to this pilot.

This result does **not** establish enforcement on the existing wishlist Data API, privileged room RPCs, all Edge paths, Postgres Changes DELETE or Presence; those need separately authorized integration, isolated tests, and an agreed rollout policy. A browser popup is not physical-phone Telegram Mini App verification. No real messages, actual account grants, or production changes were made.
