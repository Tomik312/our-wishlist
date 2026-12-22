create table if not exists public.wishlist_profiles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  telegram_id bigint not null unique,
  chat_id bigint not null,
  display_name text not null,
  username text,
  photo_url text,
  updated_at timestamptz not null default now()
);

alter table public.wishlist_profiles enable row level security;

revoke all on table public.wishlist_profiles from anon, authenticated;
grant all on table public.wishlist_profiles to service_role;

create index if not exists wishlist_profiles_telegram_id_idx
  on public.wishlist_profiles (telegram_id);