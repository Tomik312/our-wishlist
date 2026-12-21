-- Restrict exposed table privileges to the exact operations used by OurWishlist.
-- RLS and all current row policies remain enabled and unchanged.
begin;

-- Supabase's existing default ACL grants extra table privileges in public.
-- Revoke them for future tables created by the migration owner as well.
alter default privileges for role postgres in schema public
  revoke all on tables from anon, authenticated;

revoke all on table
  public.wishlist_rooms,
  public.wishlist_members,
  public.wishlist_items
from anon, authenticated;

grant select on table public.wishlist_rooms to authenticated;
grant select on table public.wishlist_members to authenticated;
-- The verified Telegram Edge Function mirrors memberships across devices for one Telegram account.
-- Browser sessions remain read-only for memberships; this grant is service-role only.
grant select, insert on table public.wishlist_members to service_role;
grant select, insert, update, delete on table public.wishlist_items to authenticated;

-- The UNIQUE constraint already creates an index on telegram_id.
-- Remove the redundant non-unique index while retaining uniqueness enforcement.
drop index if exists public.wishlist_profiles_telegram_id_idx;

commit;
