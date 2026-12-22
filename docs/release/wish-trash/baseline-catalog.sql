-- Read-only. Capture these results before and after deployment; they must match.
-- No SELECT on any business, archive or auth table. Digests compare catalog definitions only.
with tabs as (
 select c.oid,c.relname,c.relacl,c.relrowsecurity,c.relforcerowsecurity from pg_class c
 where c.relnamespace='public'::regnamespace and c.relname in
 ('wishlist_rooms','wishlist_members','wishlist_items','wishlist_profiles','wishlist_device_identities')
), columns_now as (
 select a.attname,format_type(a.atttypid,a.atttypmod) typ,a.attnotnull required
 from pg_attribute a where a.attrelid='public.wishlist_items'::regclass and a.attnum>0 and not a.attisdropped
), expected(attname,typ,required) as (values
 ('id','uuid',true),('room_id','uuid',true),('text','text',true),('done','boolean',true),
 ('created_at','timestamp with time zone',true),('url','text',false),('description','text',false),
 ('priority','smallint',true),('category_id','text',false),('planned_for','date',false),
 ('estimated_price_kopecks','integer',false)
), cols_delta as (
 (select * from columns_now except select * from expected) union all
 (select * from expected except select * from columns_now)
), pol as (
 select p.tablename,p.policyname,p.permissive,p.roles,p.cmd,p.qual,p.with_check from pg_policies p
 where p.schemaname='public' and p.tablename in(select relname from tabs)
), grans as (
 select t.relname,role,priv,has_table_privilege(role,t.oid,priv) granted,
 (role='authenticated' and ((t.relname in ('wishlist_rooms','wishlist_members') and priv='SELECT') or
 (t.relname='wishlist_items' and priv in ('SELECT','INSERT','UPDATE','DELETE')))) expected
 from tabs t cross join unnest(array['anon','authenticated']) role
 cross join unnest(array['SELECT','INSERT','UPDATE','DELETE','TRUNCATE','REFERENCES','TRIGGER','MAINTAIN']) priv
), pub as (
 select pubname,schemaname,tablename,attnames,rowfilter from pg_publication_tables where pubname='supabase_realtime'
)
select not exists(select 1 from cols_delta) as exact_item_columns,
 (select count(*)=5 and bool_and(relrowsecurity) from tabs) as app_rls,
 (select count(*)=6 and bool_and(roles=array['authenticated']::name[]) from pol) as expected_scoped_policy_count_and_roles,
 (select bool_and(granted=expected) from grans) as effective_browser_table_acl,
 (select count(*)=3 and bool_and(convalidated) from pg_constraint where conrelid='public.wishlist_items'::regclass and conname in
 ('wishlist_items_category_id_check','wishlist_items_planned_for_supported','wishlist_items_estimated_price_range')) as optional_field_constraints,
 (exists(select 1 from pg_publication where pubname='supabase_realtime' and not puballtables)
 and exists(select 1 from pub where schemaname='public' and tablename='wishlist_items')
 and not exists(select 1 from pub where schemaname='owl_trash_private')) as scoped_realtime,
 (select md5(coalesce(jsonb_agg(to_jsonb(p) order by p.tablename,p.policyname)::text,'')) from pol p) as policies_digest,
 (select md5(coalesce(jsonb_agg(jsonb_build_array(t.relname,t.relacl::text,t.relrowsecurity,t.relforcerowsecurity) order by t.relname)::text,'')) from tabs t) as table_acl_rls_digest,
 (select md5(coalesce(jsonb_agg(to_jsonb(p) order by schemaname,tablename)::text,'')) from pub p) as publication_digest;
