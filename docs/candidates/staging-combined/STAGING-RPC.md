# Stage 2 / discussion — isolated and optional hosted acceptance
Exact Staging project: `sjdypwutolbovmjkmcas`. No feature flag on normal production builds. This candidate uses the existing authenticated SDK client and its PostgREST RPC builder `rpc(...).abortSignal(signal)`; no direct private tables, personally identifying author data, or notifications. A successful cloud SQL rollback proof is not a test of login or app WebView.

## Builds
- Normal build: use original environment (no new flags). It must not include discussion labels/endpoints or call them. CAS and completion are separately opted in; their flags require common Staging/loopback gate.
- Local SQL fixture: `VITE_OURWISHLIST_BACKEND=fixture VITE_OURWISHLIST_DISCUSSION=1 npm run build:react -- --outDir ../test-results/discussion-built`; loopback only, no production key, a same-origin fixture SDK. `OWL_DISCUSSION_TARGET=fixture playwright test -c tests/discussion/playwright.config.mjs`.
- Staging fixture: same build except BACKEND=staging, STAGING_SUPABASE_URL exact `https://sjdypwutolbovmjkmcas.supabase.co`, STAGING_SUPABASE_KEY a **synthetic public-shaped dummy key**, STAGING_ORIGIN `http://127.0.0.1:4787` and output `../test-results/discussion-staging`. Run the same suite with `OWL_DISCUSSION_TARGET=staging`. Local browser intercepts SDK calls into a disposable PostgreSQL instance with the combined candidate; no HTTPS network calls allowed. Test fixture accepts no real user data.
- Invalid Staging configuration must refuse SDK creation (never fall back). Default-production build with erroneous DISCUSSION=1 still hides feature and emits no new RPC.
- Actual Staging build: only reviewed exact endpoint, verified public publishable/legacy anon key from Staging, and explicit dedicated origin (not main GitHub Pages host). Do not use a secret/service-role credential. Build output goes into a separate directory, never default Pages assets. No server key committed. For an intentionally local browser application, origin must be exact (including port), e.g. http://127.0.0.1:4787. Actual Staging visual access requires a valid existing authenticated and server-verified room membership for discussion.

## Independent real API acceptance (requires supervised synthetic cleanup)
Metadata showed **zero Edge Functions in Staging**. The production Telegram register path calls ourwishlist-api with signed initData; replicating that would require separately approved authentication infrastructure, not allowed here. An unverified anonymous account alone is intentionally denied discussion. The following optional SDK harness therefore tests SQL/PostgREST, not real Telegram identities. Do not execute if anonymous auth is disabled or a cleanup operator is unavailable; the transaction-rolled-back SQL proof is already the safer valid database-level verification.

Run `OWL_STAGING_PROOF=STAGING_ONLY OWL_STAGING_PUBLIC_KEY=<staging-public-key> node tests/discussion/hosted-smoke.mjs` only from an environment with trusted official Supabase JS installed. This script is NOT part of app/CI, does not install dependencies, and uses an origin-restricted fetch implementation. It holds access tokens only in memory. All three signup operations are anonymous without mail/phone, each metadata `owl_rehearsal_nonce` is a new random UUID, and it prints only the test UUIDs and nonce. Do **not** enter a key in source, shell history, chat or logs. If auth is unavailable stop immediately; no workaround with real Telegram credentials or service key.

At the prompt, an authorized Staging DB operator must confirm empty app tables and the nonce/three returned UUIDs together against auth.users.is_anonymous and raw_user_meta_data. In one transaction insert ONLY three test-specific arbitrary negative Telegram IDs into wishlist_device_identities; never connect real accounts or create a profile. Example parameterized pattern:

```sql
-- Replace placeholders only with exact nonce/three synthetic UUIDs printed by this invocation.
-- Always use the authorized STAGING database; verify 3 matching records before INSERT.
begin;
do $$
declare ids uuid[]:=array['<a>'::uuid,'<b>'::uuid,'<x>'::uuid];
  marker text:='<nonce>';
begin
 assert (select count(*)=3 from auth.users where id=any(ids)
  and is_anonymous and raw_user_meta_data->>'owl_rehearsal_nonce'=marker);
 assert not exists(select from public.wishlist_device_identities where user_id=any(ids));
 assert not exists(select from public.wishlist_rooms);
 insert into public.wishlist_device_identities(user_id,telegram_id)
  values(ids[1],-620630100001),(ids[2],-620630100002),(ids[3],-620630100003);
end $$;
commit;
```

With only these verified test identities, type ATTACHED. The script runs create/join/conditional revision, complete, reaction, idempotent comment retry, archive/restore and outsider denial via the actual user-authenticated PostgREST endpoint. It signs out the synthetic sessions and pauses for cleanup. If any signup response is lost, the nonce allows an operator to locate exactly the attempted test accounts even without returned UUID. **Do not leave synthetic rows or Auth users.** Cleanup must select and verify exact nonce-associated anonymous accounts and exact test UUIDs before deleting; remove only rooms created by those IDs, then those users (their test-dependent rows cascade). Example guarded SQL, substitute the same exact nonce and IDs (if a signup failed, query only that nonce first and use its confirmed list):

```sql
begin;
do $$
declare ids uuid[]:=array['<confirmed-synthetic-id>'::uuid]; marker text:='<nonce>';
begin
 assert cardinality(ids)>0 and cardinality(ids)<=3;
 assert (select count(*)=cardinality(ids) from auth.users where id=any(ids)
  and is_anonymous and raw_user_meta_data->>'owl_rehearsal_nonce'=marker);
 -- Refuse deleting a test room into which any non-test account joined.
 assert not exists(select from public.wishlist_rooms r join public.wishlist_members m on m.room_id=r.id
  where r.created_by=any(ids) and not(m.user_id=any(ids)));
 delete from public.wishlist_rooms where created_by=any(ids);
 delete from auth.users where id=any(ids) and is_anonymous
  and raw_user_meta_data->>'owl_rehearsal_nonce'=marker;
end $$;
commit;
```

Verify test Auth IDs absent and the same project counts as before. No global user deletes, no broad purges, no production operations, no service key. This script has not sent any hosted request; its syntax and local browser RPC/SQL test counterpart are verified. It cannot prove auth availability until supervised execution. Actual real Telegram and physical devices remain unverified.

## Actual authorized Staging checks — 23 December 2026
The exact 32,724-byte from-current-staging.sql, SHA256 81486590587393787b8d8cc0353e97f33c2a32263deb04c5d90a2cbce9254d9d, was applied only to the initially empty OurWishlist Staging project with migration 20261223195635. No production changes. The prerequisite was needed because the historical Staging lab had removed the archive objects. All metadata assertions succeeded, including unchanged pre/post policy, ACL/RLS and normalized publication digests. The API wrappers are scoped to authenticated participants; private tables are not directly readable by browser roles and are not in Realtime publication.
The exact hosted-proof.sql, SHA256 3c7c318868bc0a4a2897164667f888aed4b0fc2de29ff7f89d3954a7761ddf84, succeeded on the real Staging database, with ten aggregate counts zero after rollback. It used synthetic SQL role impersonation, not authentic Telegram sessions. Two actual public HTTP calls with only the Staging public key (anonymous items read and discussion-page RPC) were rejected with HTTP 401 / PostgreSQL 42501. Auth settings endpoint reports anonymous_users=false; Staging has zero Edge Functions. Do not enable new authentication modes or deploy Telegram functions without a separate product/security decision. No login with an actual phone and no notifications sent.
Combined client (discussion, date and CAS) was tested using the exact Stage2 UI as a local build: 60/60 unit, 13/13 opt-in browser tests plus two intentionally skipped gate tests; 3/3 default-backend negative tests plus two intentionally skipped opt-in tests. Actual Staging build compiled with its public key and exact loopback origin, but was not published. No key is in this source patch; no test-real build assets are included. Legacy blind writers remain a production rollout restriction.
