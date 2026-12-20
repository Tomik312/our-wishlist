-- 1 = low, 2 = normal, 3 = high. Existing wishes become normal priority.
alter table public.wishlist_items
  add column if not exists priority smallint not null default 2;

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'wishlist_items_priority_check'
      and conrelid = 'public.wishlist_items'::regclass
  ) then
    alter table public.wishlist_items
      add constraint wishlist_items_priority_check
      check (priority between 1 and 3);
  end if;
end
$$;

comment on column public.wishlist_items.priority is
  'Wish priority: 1 = low, 2 = normal, 3 = high.';
