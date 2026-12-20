alter table public.wishlist_items
  add column if not exists url text;

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'wishlist_items_url_http_check'
      and conrelid = 'public.wishlist_items'::regclass
  ) then
    alter table public.wishlist_items
      add constraint wishlist_items_url_http_check
      check (
        url is null or (
          char_length(url) <= 2048
          and url ~* '^https?://[^/?#[:space:]]+([/?#][^[:space:]]*)?$'
        )
      );
  end if;
end
$$;
