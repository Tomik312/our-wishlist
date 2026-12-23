-- Metadata only, intended after installing from-current-staging.sql into authorized Staging.
with tabs as (
 select c.oid,c.relname,c.relacl,c.relrowsecurity,c.relforcerowsecurity from pg_class c
 where c.relnamespace='public'::regnamespace and c.relname in ('wishlist_rooms','wishlist_members','wishlist_items','wishlist_profiles','wishlist_device_identities')
), pol as (
 select tablename,policyname,permissive,roles,cmd,qual,with_check from pg_policies
 where schemaname='public' and tablename in (select relname from tabs)
), grans as (
 select t.relname,role,priv,has_table_privilege(role,t.oid,priv) granted,
 (role='authenticated' and ((t.relname in ('wishlist_rooms','wishlist_members') and priv='SELECT') or (t.relname='wishlist_items' and priv in ('SELECT','INSERT','UPDATE','DELETE')))) expected
 from tabs t cross join unnest(array['anon','authenticated']) role cross join unnest(array['SELECT','INSERT','UPDATE','DELETE','TRUNCATE','REFERENCES','TRIGGER','MAINTAIN']) priv
), pub as (
 select pubname,schemaname,tablename,array(select c from unnest(attnames)c where c not in ('completed_at','content_revision')) as attnames,rowfilter
 from pg_publication_tables where pubname='supabase_realtime'
), priv as (
 select oid,relrowsecurity from pg_class
 where relkind='r' and relnamespace in ('owl_trash_private'::regnamespace,'owl_discussion_private'::regnamespace)
), api as (
 select oid,proname,prosecdef,proconfig from pg_proc where pronamespace='public'::regnamespace and proname in
 ('wish_trash_available','move_wish_to_trash','list_wish_trash','restore_trashed_wish','wish_discussion_page','open_wish_discussion','save_wish_comment','remove_wish_comment','set_wish_reaction')
), trg as (
 select tgname,tgenabled from pg_trigger where tgrelid='public.wishlist_items'::regclass and not tgisinternal
), roles as (select unnest(array['anon','authenticated','service_role']) r)
select
 (select count(*)=5 and bool_and(relrowsecurity) from tabs) as app_rls,
 (select count(*)=6 and bool_and(roles=array['authenticated']::name[]) from pol) as scoped_policy_count,
 (select bool_and(granted=expected) from grans) as effective_browser_table_acl,
 (select md5(coalesce(jsonb_agg(to_jsonb(p) order by p.tablename,p.policyname)::text,'')) from pol p) as policies_digest,
 (select md5(coalesce(jsonb_agg(jsonb_build_array(t.relname,t.relacl::text,t.relrowsecurity,t.relforcerowsecurity) order by t.relname)::text,'')) from tabs t) as table_acl_rls_digest,
 (select md5(coalesce(jsonb_agg(to_jsonb(p) order by schemaname,tablename)::text,'')) from pub p) as normalized_publication_digest,
 ((select count(*)=2 from pg_attribute where attrelid='public.wishlist_items'::regclass and
 ((attname='completed_at' and atttypid='timestamptz'::regtype and not attnotnull) or (attname='content_revision' and atttypid='uuid'::regtype and attnotnull)))
 and (select count(*)=13 from pg_attribute where attrelid='public.wishlist_items'::regclass and attnum>0 and not attisdropped)) as exact_new_columns,
 (select count(*)=4 and bool_and(relrowsecurity) from priv) as private_rls,
 not exists(select from priv cross join roles cross join unnest(array['SELECT','INSERT','UPDATE','DELETE','TRUNCATE','REFERENCES','TRIGGER','MAINTAIN']) p where has_table_privilege(r,oid,p)) as no_private_table_access,
 not exists(select from pg_policies where schemaname in ('owl_trash_private','owl_discussion_private','owl_text_cas_private','owl_memory_private')) as no_private_table_policy,
 not exists(select from pg_publication_tables where schemaname in ('owl_trash_private','owl_discussion_private','owl_text_cas_private','owl_memory_private')) and not exists(select from pg_publication where puballtables) as no_private_publication,
 (select count(*)=9 and bool_and(not prosecdef and proconfig @> array['search_path=""'] and has_function_privilege('authenticated',oid,'execute') and not has_function_privilege('anon',oid,'execute') and not has_function_privilege('service_role',oid,'execute')) from api) as scoped_invoker_rpcs,
 (select count(*)=7 and bool_and(tgenabled='O' and tgname in ('owl_explicit_trash_move','owl_explicit_trash_restore','zz_discussion_archive','zz_discussion_restore','zz_discussion_rekey','owl_record_completion','owl_stamp_content_revision')) from trg) as reviewed_lifecycle_triggers,
 not exists(select from pg_proc f cross join roles where f.pronamespace in ('owl_memory_private'::regnamespace,'owl_text_cas_private'::regnamespace) and has_function_privilege(r,oid,'execute')) as server_owned_trigger_functions;
