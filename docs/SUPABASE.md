# Supabase architecture and deployment

This document describes the Supabase resources used by OurWishlist. It intentionally contains no API keys, bot tokens, webhook secrets or user data.

## Project

- Supabase project: `ehfwenpvztiqcvojkzun`
- Region: `eu-west-1`
- PostgreSQL: 17.x
- Browser hosting: GitHub Pages

## Edge Functions

### `ourwishlist-api`

The app invokes this function for Telegram identity registration, participant profile lookup and Telegram notifications.

Supabase platform JWT verification is disabled for this function because the handler performs the complete request checks itself:

1. Reads the bearer token from the request and validates it using `admin.auth.getUser(accessToken)`.
2. Validates the Telegram Mini App `initData` HMAC, required fields and timestamp.
3. On registration, binds the anonymous Supabase session to one Telegram identity.
4. For subsequent actions, checks that the signed Telegram identity matches the Telegram identity already bound to this session.
5. Checks room membership before returning participant information or sending notifications.

Keep this validation in the Edge Function. Do not rely on client-side checks and do not enable platform JWT verification without updating and testing the request contract.

Required server-side secrets:
- `TELEGRAM_BOT_TOKEN`
- `SUPABASE_SECRET_KEYS` (preferred) or legacy `SUPABASE_SERVICE_ROLE_KEY`

`SUPABASE_URL` is supplied by the Supabase runtime. Never copy a service-role key into the browser bundle or this repository.

### `ourwishlist-telegram`

This function receives Telegram bot webhook updates and handles `/start`. Supabase platform JWT verification is disabled because it is a server-to-server webhook, authenticated using Telegram's `x-telegram-bot-api-secret-token` header.

Required server-side secrets:
- `TELEGRAM_BOT_TOKEN`
- `TELEGRAM_WEBHOOK_SECRET`

The function sets the chat menu button and sends the Mini App launch button. The source is version-controlled at `supabase/functions/ourwishlist-telegram/index.ts`.

## Database access model

The browser uses Supabase anonymous Auth sessions. These sessions receive the PostgreSQL `authenticated` role; the word *anonymous* in Supabase Auth does not mean that the Data API is using the PostgreSQL `anon` role.

All five application tables have RLS enabled:

| Table | Browser access | Purpose |
| --- | --- | --- |
| `wishlist_rooms` | SELECT for room members | Shared room metadata |
| `wishlist_members` | SELECT for own membership | Membership checks |
| `wishlist_items` | SELECT / INSERT / UPDATE / DELETE for room members | Wishes |
| `wishlist_profiles` | No direct browser access | Telegram participant profiles and the account-level active room, server-only |
| `wishlist_device_identities` | No direct browser access | Session-to-Telegram identity binding, server-only |

Room creation and joining use `create_wishlist_room()` and `join_wishlist_room(text)`. Both are SECURITY DEFINER functions with an empty search path, require `auth.uid()`, and are executable only by `authenticated`. They are needed because the browser must not receive direct INSERT privileges on room or membership tables.

A Telegram account can have several anonymous Supabase sessions across devices. Registration now unions room memberships from every verified session bound to the same Telegram ID and mirrors that membership set onto the current device. The canonical profile stores `active_room_id`, so a new desktop or phone session can restore the room explicitly selected on another device; a device-local exit still overrides auto-restore on that device.

The least-privilege migration `20261221012703_harden_wishlist_table_grants.sql` is applied in production. It removes unnecessary table privileges (including TRUNCATE, REFERENCES, TRIGGER and MAINTAIN) from `anon` and `authenticated`, then restores only required operations. It also removes a duplicate non-unique profile index while preserving the unique Telegram ID constraint.

Post-migration read-only verification confirmed:
- `anon` has no direct table privileges for the five application tables.
- `authenticated` has SELECT on rooms and own memberships, plus SELECT/INSERT/UPDATE/DELETE on wishlist items.
- `authenticated` has no TRUNCATE, REFERENCES, TRIGGER or MAINTAIN on the application tables.
- `wishlist_profiles` and `wishlist_device_identities` remain inaccessible to browser roles.
- RLS is still enabled on all five tables, and the six existing user-facing policies are unchanged.
- The duplicate non-unique `wishlist_profiles_telegram_id_idx` is gone; the unique `wishlist_profiles_telegram_id_key` index remains.

## Migrations and reproducibility

All nine historical versions in the hosted migration ledger before the category rollout have corresponding files in `supabase/migrations/`. The three earliest missing files (versions `20261220101527`, `20261220101648`, `20261220110846`) were recovered from the original stored DDL, not reconstructed from guessed SQL. Their UTF-8 SHA-256 values were checked against read-only migration metadata and are recorded in [the isolated test](../tests/db/verify-bootstrap.mjs). No application rows were exported. The three historical indexes on items (room, creation time), memberships (user), and rooms (owner) were also confirmed in the live catalog; a later migration intentionally removes the obsolete non-unique profile index.

**Clean SQL test database:** the original base tables predate that ledger. Its first migration indexes existing tables, so migrations alone are not a bootstrap. In a disposable, unlinked database with Supabase-compatible platform objects, apply the repository’s unmodified `supabase_setup.sql` once, then the tracked migrations in order. The [automated procedure](TESTING.md#изолированная-проверка-начальной-sql-схемы-без-сети-к-supabase) uses an in-memory PostgreSQL instance and synthetic platform objects. This verifies the application SQL and a synthetic snapshot restore, not every hosted setting or a native PostgreSQL backup. Do not apply this bootstrap, repair the migration history, or replay the old files on a live project.

Do not edit applied migrations in place. Add new timestamped migration files and verify their effects with read-only SQL queries and Supabase advisors.

## Production deployment status

1. `ourwishlist-api` is deployed as active version 9 with `verify_jwt = false`; it validates Telegram-bound sessions, reconciles room memberships across all devices for one Telegram account, and restores the account-level active room.
2. `ourwishlist-telegram` is deployed as active version 24 with `verify_jwt = false`; the retrieved live source matches GitHub `main` byte-for-byte.
3. The Telegram Mini App launch URL uses cache-buster `?v=d5718e9d65e5f040d74a628dbb271485a9324b29`, corresponding to the audited static app release.
4. A public GET health-check of `/functions/v1/ourwishlist-telegram` returned `OurWishlist Telegram webhook is running`.
5. Migrations `20261221012703_harden_wishlist_table_grants` and `20261221093437_add_account_active_room` are applied. The production `active_room_id` column exists; RLS, policies, current grants, default privileges, profile indexes and the nine-version migration history were verified with read-only SQL queries.
6. Required secrets are expected to remain in Supabase's function secret store: `TELEGRAM_BOT_TOKEN` and `TELEGRAM_WEBHOOK_SECRET`. Secret values were not retrieved or exposed.
7. A real Telegram `/start` message and delivery of its greeting/launch button have not been tested; complete that check from a controlled test chat. Do not send test messages to unrelated users.

### Optional categories

Two additive migrations expand `public.wishlist_items.category_id` and then validate its bounded CHECK in a separate transaction. No default, backfill, table-level privileges or RLS policies change. An unassigned wish has SQL NULL. If the client is rolled back, leave the column and existing category values in place. See [the rollout and backout procedure](CATEGORY_ROLLOUT.md). The native recovery fixture now checks that an assigned category survives restore and remains visible only within the owning room.

### Shared plan day

`public.wishlist_items.planned_for` is an optional calendar date with no default or backfill. The two forward migrations add the column with a bounded CHECK and validate that CHECK separately, both with a two-second lock timeout. Existing categories, grants, RLS and Realtime publication are unchanged. Roll back the client, not people's assignments. See [calendar release and tests](../tests/plans-fixture/README.md).

### Optional wish estimate (RUB)
`public.wishlist_items.estimated_price_kopecks` is nullable integer with no default, measured in whole kopecks, constrained to 0…999999999. Add and validate are separate forward migrations with a bounded lock timeout. Zero is distinct from NULL; title/date/category-only clients do not overwrite existing estimates. No grants, policies, publication, storage or payments are introduced. To roll back the client, disable the build flag and retain people's values. See [price rollout and verification](../tests/price-fixture/README.md).
