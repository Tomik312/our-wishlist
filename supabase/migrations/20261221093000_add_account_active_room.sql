-- Store one explicitly selected room per verified Telegram account.
-- Browser roles cannot read or modify wishlist_profiles directly; the Edge Function
-- maintains this value after it validates the session's Telegram identity and room membership.
alter table public.wishlist_profiles
  add column if not exists active_room_id uuid
  references public.wishlist_rooms(id) on delete set null;

comment on column public.wishlist_profiles.active_room_id is
  'Last room selected by this Telegram account across its linked devices; Edge Function only.';