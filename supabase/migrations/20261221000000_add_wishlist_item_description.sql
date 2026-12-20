alter table public.wishlist_items
  add column if not exists description text;

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'wishlist_items_description_length_check'
      and conrelid = 'public.wishlist_items'::regclass
  ) then
    alter table public.wishlist_items
      add constraint wishlist_items_description_length_check
      check (description is null or char_length(description) <= 1200);
  end if;
end
$$;
