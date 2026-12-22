-- Explicit opt-in wish archive and lossless restore. No automatic purge; never drop a populated archive.
begin;
set local lock_timeout='2s';
create schema owl_trash_private;
revoke all on schema owl_trash_private from public, anon, authenticated, service_role;
grant usage on schema owl_trash_private to authenticated;

-- The client-generated entry UUID is the idempotency key scoped to its room.
-- After restoration, retain only the routing receipt; no title or other wish contents.
create table owl_trash_private.entries(
 room_id uuid not null references public.wishlist_rooms(id) on delete cascade,
 entry_id uuid not null,
 item_id uuid not null,
 deleted_at timestamptz not null default pg_catalog.clock_timestamp(),
 snapshot jsonb,
 primary key(room_id,entry_id)
);
alter table owl_trash_private.entries enable row level security;
revoke all on table owl_trash_private.entries from public,anon,authenticated,service_role;
create index owl_trash_room_page on owl_trash_private.entries(room_id,deleted_at desc,entry_id desc) where snapshot is not null;

create function public.wish_trash_available(p_room uuid) returns boolean
language sql stable security invoker set search_path='' as $$
 select exists (select 1 from public.wishlist_members m where m.room_id=p_room and m.user_id=auth.uid());
$$;

-- Gate helper invocations on CURRENT membership; lock membership through the action.
-- Serialize actions for an operation ID even when no receipt exists yet.
create function owl_trash_private.lock_entry(p_room uuid,p_entry uuid) returns jsonb
language plpgsql volatile security definer set search_path='' as $$
declare state jsonb;
begin
 if p_entry is null or p_room is null then return null; end if;
 perform 1 from public.wishlist_members m where m.room_id=p_room and m.user_id=auth.uid() for key share;
 if not found then return null; end if;
 perform pg_advisory_xact_lock(hashtextextended('ourwishlist-trash/'||p_room::text||'/'||p_entry::text,0));
 select jsonb_build_object('item',a.item_id,'snapshot',a.snapshot) into state
 from owl_trash_private.entries a where a.room_id=p_room and a.entry_id=p_entry;
 return coalesce(state,'{}'::jsonb);
end $$;

-- Snapshot only when the explicit RPC actually deleted an authorized active row.
-- Normal legacy DELETE, including cascading deletes, is deliberately unchanged.
create function owl_trash_private.capture_move() returns trigger
language plpgsql security definer set search_path='' set timezone='UTC' as $$
begin
 insert into owl_trash_private.entries(room_id,entry_id,item_id,snapshot)
 values(old.room_id,current_setting('ourwishlist.trash_entry',true)::uuid,old.id,to_jsonb(old));
 return null;
end $$;
create trigger owl_explicit_trash_move after delete on public.wishlist_items
for each row when(current_setting('ourwishlist.trash_item',true)=old.id::text and nullif(current_setting('ourwishlist.trash_entry',true),'') is not null)
execute function owl_trash_private.capture_move();

create function public.move_wish_to_trash(p_room uuid,p_item uuid,p_entry uuid,p_expected jsonb) returns text
language plpgsql volatile security invoker set search_path='' as $$
declare state jsonb; current_row jsonb; desired jsonb; moved uuid;
 prev_item text:=coalesce(current_setting('ourwishlist.trash_item',true),'');
 prev_entry text:=coalesce(current_setting('ourwishlist.trash_entry',true),'');
begin
 if p_item is null then return 'unavailable'; end if;
 state:=owl_trash_private.lock_entry(p_room,p_entry);
 if state is null then return 'unavailable'; end if;
 if state ? 'item' then
  if state->>'item'<>p_item::text then return 'conflict'; end if;
  return case when state->'snapshot'='null'::jsonb then 'restored' else 'moved' end;
 end if;
 select to_jsonb(w) into current_row from public.wishlist_items w
 where w.room_id=p_room and w.id=p_item for update;
 if not found then return 'unavailable'; end if;
 -- All visible mutable fields are required. If a column is added in future,
 -- fail closed until the serializer and its tests have been reviewed.
 if jsonb_typeof(p_expected) is distinct from 'object' or not
    p_expected ?& array['text','description','url','done','priority','category_id','planned_for','estimated_price_kopecks']
 then return 'conflict'; end if;
 current_row:=(current_row-array['room_id','id','created_at']) ||
  jsonb_build_object('description',nullif(current_row->>'description',''),'url',nullif(current_row->>'url',''));
 desired:=p_expected || jsonb_build_object('description',nullif(p_expected->>'description',''),'url',nullif(p_expected->>'url',''));
 if current_row is distinct from desired then return 'conflict'; end if;
 perform set_config('ourwishlist.trash_item',p_item::text,true);
 perform set_config('ourwishlist.trash_entry',p_entry::text,true);
 delete from public.wishlist_items where room_id=p_room and id=p_item returning id into moved;
 perform set_config('ourwishlist.trash_entry',prev_entry,true);
 perform set_config('ourwishlist.trash_item',prev_item,true);
 return case when moved is null then 'unavailable' else 'moved' end;
end $$;

-- Keep all data-reading privileged logic in a non-exposed schema.
create function owl_trash_private.read_page(p_room uuid,p_before timestamptz,p_before_id uuid)
returns table(entry_id uuid,deleted_at timestamptz,title text)
language sql stable security definer set search_path='' as $$
 select a.entry_id,a.deleted_at,a.snapshot->>'text' from owl_trash_private.entries a
 where a.room_id=p_room and a.snapshot is not null and exists
 (select 1 from public.wishlist_members m where m.room_id=a.room_id and m.user_id=auth.uid())
 and ((p_before is null and p_before_id is null) or
      (p_before is not null and p_before_id is not null and (a.deleted_at,a.entry_id)<(p_before,p_before_id)))
 order by a.deleted_at desc,a.entry_id desc limit 30;
$$;
create function public.list_wish_trash(p_room uuid,p_before timestamptz default null,p_before_id uuid default null)
returns table(entry_id uuid,deleted_at timestamptz,title text)
language sql stable security invoker set search_path='' as $$
 select * from owl_trash_private.read_page(p_room,p_before,p_before_id);
$$;

-- Clear the snapshot only after the actual authorized active INSERT exactly matches it.
-- An unrelated conflicting active UUID is never updated/replaced or silently rekeyed.
create function owl_trash_private.finish_restore() returns trigger
language plpgsql security definer set search_path='' set timezone='UTC' as $$
begin
 update owl_trash_private.entries a set snapshot=null where a.room_id=new.room_id and a.item_id=new.id
 and a.entry_id=current_setting('ourwishlist.trash_restore',true)::uuid and a.snapshot=to_jsonb(new);
 if not found then raise exception 'Stored wish changed; restoration not applied'; end if;
 return null;
end $$;
create trigger owl_explicit_trash_restore after insert on public.wishlist_items
for each row when(nullif(current_setting('ourwishlist.trash_restore',true),'') is not null)
execute function owl_trash_private.finish_restore();

create function public.restore_trashed_wish(p_room uuid,p_entry uuid) returns text
language plpgsql volatile security invoker set search_path='' as $$
declare state jsonb; inserted uuid; prev text:=coalesce(current_setting('ourwishlist.trash_restore',true),'');
begin
 state:=owl_trash_private.lock_entry(p_room,p_entry);
 if state is null or not(state ? 'item') then return 'unavailable'; end if;
 if state->'snapshot'='null'::jsonb then return 'restored'; end if;
 perform set_config('ourwishlist.trash_restore',p_entry::text,true);
 insert into public.wishlist_items select(jsonb_populate_record(null::public.wishlist_items,state->'snapshot')).*
 on conflict(id) do nothing returning id into inserted;
 perform set_config('ourwishlist.trash_restore',prev,true);
 return case when inserted is null then 'conflict' else 'restored' end;
end $$;

revoke all on all functions in schema owl_trash_private from public,anon,authenticated,service_role;
revoke all on function public.move_wish_to_trash(uuid,uuid,uuid,jsonb),public.list_wish_trash(uuid,timestamptz,uuid),
 public.restore_trashed_wish(uuid,uuid),public.wish_trash_available(uuid) from public,anon,authenticated,service_role;
grant execute on function owl_trash_private.lock_entry(uuid,uuid),owl_trash_private.read_page(uuid,timestamptz,uuid),
 public.move_wish_to_trash(uuid,uuid,uuid,jsonb),public.list_wish_trash(uuid,timestamptz,uuid),
 public.restore_trashed_wish(uuid,uuid),public.wish_trash_available(uuid) to authenticated;
notify pgrst,'reload schema';
commit;
