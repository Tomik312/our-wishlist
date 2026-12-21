-- Restrict exposed table privileges to the exact operations used by OurWishlist.
-- RLS remains enabled and all existing policies remain unchanged.
begin;

revoke all on table
  public.wishlist_rooms,
  public.wishlist_members,
  public.wishlist_items
from anon, authenticated;

grant select on table public.wishlist_rooms to authenticated;
grant select on table public.wishlist_members to authenticated;
grant select, insert, update, delete on table public.wishlist_items to authenticated;

commit;
