select 'catalog-ok' where
 (select count(*) from pg_class c join pg_namespace n on n.oid=c.relnamespace
  where n.nspname='public' and c.relkind='r' and c.relrowsecurity)=5
 and (select count(*) from pg_policies where schemaname='public')=6
 and exists (select 1 from pg_publication_tables where pubname='supabase_realtime'
             and schemaname='public' and tablename='wishlist_items')
 and (select bool_and(has_table_privilege('authenticated','public.wishlist_items',p))
      from unnest(array['SELECT','INSERT','UPDATE','DELETE']) p)
 and not has_table_privilege('anon','public.wishlist_items','SELECT')
 and not has_table_privilege('authenticated','public.wishlist_profiles','SELECT');
set role authenticated;
set request.jwt.claim.sub='00000000-0000-4000-8000-000000000001';
select 'owner-ok' from public.wishlist_items where id='00000000-0000-4000-8000-000000000099'
 and text='Synthetic native fixture' and description='No user data' and priority=3 and done;
set request.jwt.claim.sub='00000000-0000-4000-8000-000000000002';
select 'partner-ok' from public.wishlist_items where id='00000000-0000-4000-8000-000000000099'
 and text='Synthetic native fixture' and description='No user data' and priority=3 and done;
set request.jwt.claim.sub='00000000-0000-4000-8000-000000000003';
select 'outsider-ok' where not exists(select 1 from public.wishlist_items)
 and not exists(select 1 from public.wishlist_rooms) and not exists(select 1 from public.wishlist_members);
