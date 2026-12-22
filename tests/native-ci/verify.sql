select 'catalog-ok' where
 (select count(*) from pg_class c join pg_namespace n on n.oid=c.relnamespace
  where n.nspname='public' and c.relkind='r' and c.relrowsecurity)=5
 and (select count(*) from pg_policies where schemaname='public')=6
 and exists (select 1 from pg_publication_tables where pubname='supabase_realtime'
             and schemaname='public' and tablename='wishlist_items')
 and (select bool_and(has_table_privilege('authenticated','public.wishlist_items',p))
      from unnest(array['SELECT','INSERT','UPDATE','DELETE']) p)
 and exists (select 1 from information_schema.columns where table_schema='public' and table_name='wishlist_items' and column_name='category_id' and data_type='text' and is_nullable='YES' and column_default is null)
 and exists (select 1 from pg_constraint where conrelid='public.wishlist_items'::regclass and conname='wishlist_items_category_id_check' and convalidated)
 and exists (select 1 from information_schema.columns where table_schema='public' and table_name='wishlist_items' and column_name='planned_for' and data_type='date' and is_nullable='YES' and column_default is null)
 and exists (select 1 from pg_constraint where conrelid='public.wishlist_items'::regclass and conname='wishlist_items_planned_for_supported' and convalidated)
 and exists (select 1 from information_schema.columns where table_schema='public' and table_name='wishlist_items' and column_name='estimated_price_kopecks' and data_type='integer' and is_nullable='YES' and column_default is null)
 and exists (select 1 from pg_constraint where conrelid='public.wishlist_items'::regclass and conname='wishlist_items_estimated_price_range' and convalidated)
 and not has_table_privilege('anon','public.wishlist_items','SELECT')
 and not has_table_privilege('authenticated','public.wishlist_profiles','SELECT');
set role authenticated;
set request.jwt.claim.sub='00000000-0000-4000-8000-000000000001';
select 'owner-ok' from public.wishlist_items where id='00000000-0000-4000-8000-000000000099'
 and text='Synthetic native fixture' and description='No user data' and estimated_price_kopecks=125099 and priority=3 and done and category_id='culture' and planned_for=DATE '2028-02-29';
set request.jwt.claim.sub='00000000-0000-4000-8000-000000000002';
select 'partner-ok' from public.wishlist_items where id='00000000-0000-4000-8000-000000000099'
 and text='Synthetic native fixture' and description='No user data' and estimated_price_kopecks=125099 and priority=3 and done and category_id='culture' and planned_for=DATE '2028-02-29';
set request.jwt.claim.sub='00000000-0000-4000-8000-000000000003';
select 'outsider-ok' where not exists(select 1 from public.wishlist_items)
 and not exists(select 1 from public.wishlist_rooms) and not exists(select 1 from public.wishlist_members);

-- Verify the private archive is restorable before dump AND after cold restore.
-- Roll back so both checks see the same archived fixture and the dump contains it.
begin;
set local request.jwt.claim.sub='00000000-0000-4000-8000-000000000001';
select room_id from public.wishlist_members limit 1 \gset
set local request.jwt.claim.sub='00000000-0000-4000-8000-000000000003';
select 'trash-private-ok' where not exists(select 1 from public.list_wish_trash(:'room_id'))
 and public.restore_trashed_wish(:'room_id','00000000-0000-4000-8000-000000000097')='unavailable';
set local request.jwt.claim.sub='00000000-0000-4000-8000-000000000001';
select 'trash-snapshot-ok' where exists(
 select 1 from public.list_wish_trash(:'room_id') where entry_id='00000000-0000-4000-8000-000000000097'
 and title='Synthetic archived fixture')
 and not exists(select 1 from public.wishlist_items where id='00000000-0000-4000-8000-000000000098');
select 'trash-restore-ok' where public.restore_trashed_wish(:'room_id','00000000-0000-4000-8000-000000000097')='restored';
set local request.jwt.claim.sub='00000000-0000-4000-8000-000000000002';
select 'trash-fields-ok' from public.wishlist_items where id='00000000-0000-4000-8000-000000000098' and room_id=:'room_id'
 and text='Synthetic archived fixture' and description='Saved note' and priority=3 and done
 and url='https://example.test/fixture' and category_id='culture' and planned_for=DATE '2028-02-29'
 and estimated_price_kopecks=0 and created_at=TIMESTAMPTZ '2026-01-02T03:04:05.123456Z'
 and not exists(select 1 from public.list_wish_trash(:'room_id'));
rollback;
