-- Metadata only. Together with baseline-catalog.sql, all gates must pass.
select to_regnamespace('owl_trash_private') is null as archive_namespace_unused,
 not exists(select 1 from pg_proc where pronamespace='public'::regnamespace and proname in
 ('wish_trash_available','move_wish_to_trash','list_wish_trash','restore_trashed_wish')) as rpc_names_unused,
 not exists(select 1 from pg_trigger where tgrelid='public.wishlist_items'::regclass and not tgisinternal)
 as no_unreviewed_active_row_triggers,
 not exists(select 1 from pg_publication where puballtables) as no_all_tables_publications;
