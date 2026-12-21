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
| `wishlist_profiles` | No direct browser access | Telegram participant profiles, server-only |
| `wishlist_device_identities` | No direct browser access | Session-to-Telegram identity binding, server-only |

Room creation and joining use `create_wishlist_room()` and `join_wishlist_room(text)`. Both are SECURITY DEFINER functions with an empty search path, require `auth.uid()`, and are executable only by `authenticated`. They are needed because the browser must not receive direct INSERT privileges on room or membership tables.

The least-privilege migration `20261221000000_harden_wishlist_table_grants.sql` removes unnecessary table privileges (including TRUNCATE, TRIGGER and REFERENCES) from `anon` and `authenticated`, then restores only required operations. It also removes a duplicate non-unique profile index while preserving the unique Telegram ID constraint.

## Migrations and reproducibility

The current Supabase migration history contains seven applied versions. Four corresponding SQL files are present in `supabase/migrations/`; three earlier versions are still recorded in the live history but are not present in the current GitHub tree. The root `supabase_setup.sql` remains the bootstrap schema. Until those historical scripts are recovered or a clean baseline procedure is documented, a brand-new Supabase project cannot be reproduced from the migration directory alone.

Do not edit applied migrations in place. Add new timestamped migration files and verify their effects with read-only SQL queries and Supabase advisors.

## Deployment checklist

1. Confirm the GitHub branch contains both Edge Function sources and `supabase/config.toml`.
2. Set required secrets in Supabase's function secrets store; never commit them.
3. Deploy `ourwishlist-api` and `ourwishlist-telegram` with `verify_jwt = false` as recorded in config.
4. Verify each deployed function's version and source.
5. Apply pending SQL migrations.
6. Verify RLS is still enabled and policies/grants match the documented model.
7. Test a new room, a join by invite code, a wish mutation and a Telegram `/start` from a controlled test account.
