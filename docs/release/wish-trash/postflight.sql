-- Metadata only; do not make test wishes, create sessions, or read application rows in production.
with api as (
 select proname,pg_get_function_identity_arguments(oid) args,prosecdef,proconfig,oid from pg_proc
 where pronamespace='public'::regnamespace and proname in ('wish_trash_available','move_wish_to_trash','list_wish_trash','restore_trashed_wish')
), triggers as (
 select tgname,tgenabled from pg_trigger where tgrelid='public.wishlist_items'::regclass and not tgisinternal
), roles as (select unnest(array['anon','authenticated','service_role']) r)
select (select count(*)=4 and bool_and(not prosecdef and proconfig @> array['search_path=""']
 and has_function_privilege('authenticated',oid,'execute') and not has_function_privilege('anon',oid,'execute')
 and not has_function_privilege('service_role',oid,'execute')) from api) as four_member_invoker_rpcs,
 (to_regprocedure('public.wish_trash_available(uuid)') is not null
 and to_regprocedure('public.move_wish_to_trash(uuid,uuid,uuid,jsonb)') is not null
 and to_regprocedure('public.list_wish_trash(uuid,timestamp with time zone,uuid)') is not null
 and to_regprocedure('public.restore_trashed_wish(uuid,uuid)') is not null) as exact_signatures,
 (select count(*)=2 and bool_and(tgenabled='O' and tgname in ('owl_explicit_trash_move','owl_explicit_trash_restore')) from triggers) as two_capture_triggers,
 coalesce((select relrowsecurity from pg_class where oid=to_regclass('owl_trash_private.entries')),false)
 and not exists(select 1 from roles cross join unnest(array['SELECT','INSERT','UPDATE','DELETE','TRUNCATE','REFERENCES','TRIGGER','MAINTAIN']) p
 where has_table_privilege(r,'owl_trash_private.entries',p))
 and not exists(select 1 from pg_policies where schemaname='owl_trash_private') as archive_no_direct_access,
 not exists(select 1 from pg_publication_tables where schemaname='owl_trash_private') as archive_not_published;
