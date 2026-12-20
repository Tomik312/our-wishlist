alter table public.wishlist_items
  drop constraint if exists wishlist_items_url_http_check;

alter table public.wishlist_items
  add constraint wishlist_items_url_http_check
  check (
    url is null or (
      char_length(url) <= 2048
      and url ~* '^https?://[^/@?#[:space:]]+([/?#][^[:space:]]*)?$'
    )
  );
