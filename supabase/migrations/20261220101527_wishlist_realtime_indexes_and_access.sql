
create index if not exists wishlist_items_room_id_created_at_idx
  on public.wishlist_items (room_id, created_at);
create index if not exists wishlist_members_user_id_idx
  on public.wishlist_members (user_id);

do $$
begin
  if not exists (
    select 1
    from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'wishlist_items'
  ) then
    alter publication supabase_realtime add table public.wishlist_items;
  end if;
end $$;

grant select on public.wishlist_members to authenticated;
