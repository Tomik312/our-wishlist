-- Reviewed candidate; use ONLY existing OurWishlist Staging; no production.
-- Baseline code: 358433777fccb459cc0969af11c365065e48ca27.
-- All steps succeed together or roll back. Add-only, no user field assignments or purge.
begin;
set local lock_timeout='2s';
set local statement_timeout='30s';
lock table public.wishlist_items in access exclusive mode;
do $$
begin
  if (select count(*) from public.wishlist_items)>1000
    then raise exception 'Rehearsal cap: more than 1000 wishes; no changes'; end if;
  if (select count(*) from pg_attribute where attrelid='public.wishlist_items'::regclass and attnum>0 and not attisdropped)<>11
    or exists (
      with actual as (select attname::text name,format_type(atttypid,atttypmod) typ,attnotnull required
        from pg_attribute where attrelid='public.wishlist_items'::regclass and attnum>0 and not attisdropped),
      expected(name,typ,required) as (values ('id','uuid',true),('room_id','uuid',true),('text','text',true),
       ('done','boolean',true),('created_at','timestamp with time zone',true),('url','text',false),
       ('description','text',false),('priority','smallint',true),('category_id','text',false),('planned_for','date',false),
       ('estimated_price_kopecks','integer',false))
      (select * from actual except select * from expected) union all (select * from expected except select * from actual)
    ) then raise exception 'Unexpected wish table shape; no changes'; end if;
  if exists(select from pg_publication where puballtables)
    or not exists(select from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename='wishlist_items')
    or (select count(*) from pg_constraint where conrelid='public.wishlist_items'::regclass and convalidated
      and conname in ('wishlist_items_category_id_check','wishlist_items_planned_for_supported','wishlist_items_estimated_price_range'))<>3
    or (select count(*) from pg_class where relnamespace='public'::regnamespace and relrowsecurity and relname in ('wishlist_rooms','wishlist_members','wishlist_items','wishlist_profiles','wishlist_device_identities'))<>5
    or (select count(*) from pg_policies where schemaname='public' and tablename in ('wishlist_rooms','wishlist_members','wishlist_items','wishlist_profiles','wishlist_device_identities') and roles=array['authenticated']::name[])<>6
    or exists(select from pg_namespace where nspname in ('owl_discussion_private','owl_memory_private','owl_text_cas_private'))
    then raise exception 'Unreviewed security baseline; no changes'; end if;
end $$;

-- Staging specific: refuse partial/preexisting installs. The exact checked-in prerequisite follows.
do $$
begin
  if to_regnamespace('owl_trash_private') is not null
    or exists(select from pg_proc where pronamespace='public'::regnamespace and proname in ('wish_trash_available','move_wish_to_trash','list_wish_trash','restore_trashed_wish'))
    or exists(select from pg_trigger where tgrelid='public.wishlist_items'::regclass and not tgisinternal)
    then raise exception 'Trash baseline already exists or partial install; stop without changes'; end if;
  if exists(select from public.wishlist_items) or exists(select from public.wishlist_rooms)
    or exists(select from public.wishlist_members) or exists(select from public.wishlist_device_identities)
    or exists(select from public.wishlist_profiles)
    then raise exception 'Current Staging expected empty; no changes'; end if;
end $$;

-- Exact checked-in archive prerequisite (outer transaction only normalized).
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

-- Refuse unknown versions, permissions or publication state. The candidate assumes the two
-- exact original archive triggers and no private-table access.
do $$
begin
  if to_regclass('owl_trash_private.entries') is null
    or not coalesce((select relrowsecurity from pg_class where oid=to_regclass('owl_trash_private.entries')),false)
    or exists(select from pg_publication_tables where schemaname='owl_trash_private')
    or exists(select from pg_policies where schemaname='owl_trash_private')
    or exists(select from unnest(array['anon','authenticated','service_role']) r
       cross join unnest(array['SELECT','INSERT','UPDATE','DELETE','TRUNCATE','REFERENCES','TRIGGER','MAINTAIN']) p
       where has_table_privilege(r,'owl_trash_private.entries',p))
    or (select count(*) from pg_proc where pronamespace='public'::regnamespace and proname in
       ('wish_trash_available','move_wish_to_trash','list_wish_trash','restore_trashed_wish') and not prosecdef
       and proconfig @> array['search_path=""']
       and has_function_privilege('authenticated',oid,'execute') and not has_function_privilege('anon',oid,'execute')
       and not has_function_privilege('service_role',oid,'execute'))<>4
    then raise exception 'Trash baseline missing or incompatible; no changes'; end if;
end $$;


set local lock_timeout = '2s';
do $$
begin
  if exists(select from pg_publication where puballtables)
    or 2<>(select count(*) from pg_trigger where tgrelid='public.wishlist_items'::regclass
      and not tgisinternal)
    or 2<>(select count(*) from pg_trigger where tgrelid='public.wishlist_items'::regclass
      and tgname in ('owl_explicit_trash_move','owl_explicit_trash_restore') and tgenabled='O')
    then raise exception 'Unreviewed publication or wish lifecycle triggers'; end if;
end $$;
create schema owl_discussion_private;
revoke all on schema owl_discussion_private from public, anon, authenticated, service_role;
grant usage on schema owl_discussion_private to authenticated;

-- An incarnation, not just the client-provided wish UUID. A same-UUID replacement must
-- never display the archived wish's conversation, even inside the same room.
create table owl_discussion_private.threads (
  id uuid primary key default gen_random_uuid(),
  room_id uuid not null references public.wishlist_rooms(id) on delete cascade,
  item_id uuid not null,
  archive_entry uuid,
  foreign key(room_id,archive_entry) references owl_trash_private.entries(room_id,entry_id)
    deferrable initially deferred
);
create unique index owl_discussion_active on owl_discussion_private.threads(room_id,item_id) where archive_entry is null;
create unique index owl_discussion_archive on owl_discussion_private.threads(room_id,archive_entry) where archive_entry is not null;
create table owl_discussion_private.comments (
  thread_id uuid not null references owl_discussion_private.threads(id) on delete cascade,
  id uuid not null, -- Generated once per comment by the client, scoped to this incarnation.
  author_account bigint, -- Cleared together with the text on removal; never returned to clients.
  body text check (char_length(body) between 1 and 1000 and body ~ '[^[:space:]]'),
  created_at timestamptz not null default clock_timestamp(),
  revision integer not null default 1 check (revision>0),
  check ((body is null)=(author_account is null)),
  primary key(thread_id,id)
);
create index owl_discussion_page on owl_discussion_private.comments(thread_id,created_at desc,id desc) where body is not null;
create table owl_discussion_private.reactions (
  thread_id uuid not null references owl_discussion_private.threads(id) on delete cascade,
  author_account bigint not null,
  reaction text not null check (reaction in ('heart','celebrate','sparkles')),
  primary key (thread_id, author_account)
);
alter table owl_discussion_private.threads enable row level security;
alter table owl_discussion_private.comments enable row level security;
alter table owl_discussion_private.reactions enable row level security;
revoke all on all tables in schema owl_discussion_private from public,anon,authenticated,service_role;

-- The existing explicit move records a validated snapshot in its AFTER DELETE
-- trigger. The existing restore verifies that the exact snapshot was reinserted
-- before consuming it. Ours run AFTER those existing triggers (name order).
create function owl_discussion_private.bind_incarnation() returns trigger
language plpgsql security definer set search_path='' as $$
declare tid uuid; archive_id uuid;
begin
  if tg_op='INSERT' then
    archive_id := nullif(current_setting('ourwishlist.trash_restore',true),'')::uuid;
    if archive_id is not null then
      update owl_discussion_private.threads t set archive_entry=null
        where t.room_id=new.room_id and t.item_id=new.id and t.archive_entry=archive_id
        and exists(select from owl_trash_private.entries a where a.room_id=t.room_id and a.item_id=t.item_id
          and a.entry_id=archive_id and a.snapshot is null);
    end if;
    return null;
  end if;
  select t.id into tid from owl_discussion_private.threads t
    where t.room_id=old.room_id and t.item_id=old.id and t.archive_entry is null;
  if tid is null then return null; end if;
  if tg_op='UPDATE' then
    if not exists(select from owl_discussion_private.comments where thread_id=tid and body is not null)
       and not exists(select from owl_discussion_private.reactions where thread_id=tid) then
      delete from owl_discussion_private.threads where id=tid;
      return null;
    end if;
    raise exception using errcode='23514', message='A wish with a discussion cannot be transferred or rekeyed';
  end if;
  if not exists(select from public.wishlist_rooms r where r.id=old.room_id) then return null; end if;
  archive_id := nullif(current_setting('ourwishlist.trash_entry',true),'')::uuid;
  if current_setting('ourwishlist.trash_item',true)=old.id::text and archive_id is not null and
    exists(select from owl_trash_private.entries a where a.room_id=old.room_id and a.item_id=old.id and
      a.entry_id=archive_id and a.snapshot is not null) then
    update owl_discussion_private.threads set archive_entry=archive_id where id=tid;
  elsif exists(select from owl_discussion_private.comments where thread_id=tid and body is not null)
     or exists(select from owl_discussion_private.reactions where thread_id=tid) then
    raise exception using errcode='23514', message='Move this wish to the basket to preserve its discussion';
  else
    delete from owl_discussion_private.threads where id=tid;
  end if;
  return null;
end $$;
create trigger zz_discussion_archive after delete on public.wishlist_items
  for each row execute function owl_discussion_private.bind_incarnation();
create trigger zz_discussion_restore after insert on public.wishlist_items
  for each row when(nullif(current_setting('ourwishlist.trash_restore',true),'') is not null)
  execute function owl_discussion_private.bind_incarnation();
create trigger zz_discussion_rekey after update of id,room_id on public.wishlist_items
  for each row when(old.id is distinct from new.id or old.room_id is distinct from new.room_id)
  execute function owl_discussion_private.bind_incarnation();

-- Nullable response = no available, current, verified membership or bad cursor.
-- Use the server's timestamp string intact as a cursor (microseconds), not JS Date.
create function owl_discussion_private.page(p_room uuid,p_item uuid,p_before timestamptz,p_before_id uuid)
returns jsonb language sql stable security definer set search_path='' as $$
 with context as (
   select d.telegram_id as actor,t.id as tid
   from public.wishlist_device_identities d
   join public.wishlist_members m on m.user_id=d.user_id and m.room_id=p_room
   join public.wishlist_items w on w.room_id=m.room_id and w.id=p_item
   left join owl_discussion_private.threads t on t.room_id=w.room_id and t.item_id=w.id and t.archive_entry is null
   where d.user_id=(select auth.uid()) and (p_before is null)=(p_before_id is null)
 )
 select jsonb_build_object(
   'thread',x.tid,
   'comments',coalesce((select jsonb_agg(to_jsonb(c) order by c.created_at desc,c.id desc) from (
      select n.id,n.body,n.created_at,n.revision,n.author_account=x.actor as mine
      from owl_discussion_private.comments n where n.thread_id=x.tid and n.body is not null
      and (p_before is null or (n.created_at,n.id)<(p_before,p_before_id))
      order by n.created_at desc,n.id desc limit 30) c),'[]'::jsonb),
   'reactions',coalesce((select jsonb_agg(to_jsonb(r) order by r.code) from (
      select v.reaction as code,count(*) as total,bool_or(v.author_account=x.actor) as mine
      from owl_discussion_private.reactions v where v.thread_id=x.tid group by v.reaction) r),'[]'::jsonb)
 ) from context x;
$$;

-- Lock current membership/identity through the operation, then the active wish.
-- This serializes active writes with archive, rekey and the per-wish 200 comment cap.
-- No client-supplied actor or cross-room thread identifier is accepted.
create function owl_discussion_private.mutate(p_room uuid,p_item uuid,token uuid,action text,entry uuid,p_value text,expected integer)
returns text language plpgsql volatile security definer set search_path='' as $$
declare actor bigint; tid uuid; clean text; n owl_discussion_private.comments%rowtype;
begin
  select d.telegram_id into actor from public.wishlist_members m
    join public.wishlist_device_identities d on d.user_id=m.user_id
    where m.room_id=p_room and m.user_id=(select auth.uid()) for share of m,d;
  if not found then return 'unavailable'; end if;
  perform 1 from public.wishlist_items w where w.room_id=p_room and w.id=p_item for update;
  if not found then return 'unavailable'; end if;
  if action is null or action not in ('open','comment','remove','reaction') then return 'invalid'; end if;
  if action='reaction' then
    if p_value is not null and p_value not in ('heart','celebrate','sparkles') then return 'invalid'; end if;
  elsif action<>'open' then
    if entry is null or expected is null or expected<0 then return 'invalid'; end if;
    if action='comment' then
      if p_value is null or char_length(p_value)>1000 or p_value !~ '[^[:space:]]' then return 'invalid'; end if;
      clean := btrim(p_value);
    elsif expected=0 then return 'invalid'; end if;
  end if;
  select t.id into tid from owl_discussion_private.threads t where
    t.room_id=p_room and t.item_id=p_item and t.archive_entry is null;
  if action='open' then
    if tid is null then
      insert into owl_discussion_private.threads(room_id,item_id) values(p_room,p_item) returning id into tid;
    end if;
    return tid::text;
  end if;
  -- Stale retries must not attach old comments to a later same-UUID replacement.
  if token is null or tid is null or tid<>token then return 'unavailable'; end if;
  if action='reaction' then
    if p_value is null then
      delete from owl_discussion_private.reactions where thread_id=tid and author_account=actor;
      return 'removed';
    end if;
    insert into owl_discussion_private.reactions as old(thread_id,author_account,reaction) values(tid,actor,p_value)
      on conflict(thread_id,author_account) do update set reaction=excluded.reaction where old.reaction<>excluded.reaction;
    return 'saved';
  end if;
  select * into n from owl_discussion_private.comments c where c.thread_id=tid and c.id=entry;
  if expected=0 then
    if found then
      if n.author_account=actor and n.revision=1 and n.body=clean then return 'saved'; end if;
      return 'conflict';
    end if;
    if (select count(*) from owl_discussion_private.comments c where c.thread_id=tid and c.body is not null)>=200 then return 'limit'; end if;
    insert into owl_discussion_private.comments(thread_id,id,author_account,body) values(tid,entry,actor,clean);
    return 'saved';
  end if;
  if not found or n.body is null or n.author_account is distinct from actor or n.revision<>expected then return 'conflict'; end if;
  if action='remove' then
    update owl_discussion_private.comments c set body=null,author_account=null,revision=revision+1
      where c.thread_id=tid and c.id=entry; -- ID tombstone prevents delayed create retries resurrecting text.
    return 'removed';
  end if;
  update owl_discussion_private.comments c set body=clean,revision=revision+1 where c.thread_id=tid and c.id=entry;
  return 'saved';
end $$;

create function public.wish_discussion_page(p_room uuid,p_item uuid,p_before timestamptz default null,p_before_id uuid default null)
returns jsonb language sql stable security invoker set search_path='' as $$
  select owl_discussion_private.page(p_room,p_item,p_before,p_before_id);
$$;
-- Only a deliberate opening creates the lazy incarnation token, not viewing the feed.
-- Hold the row lock until the first page is read in the same RPC transaction.
create function public.open_wish_discussion(p_room uuid,p_item uuid)
returns jsonb language plpgsql volatile security invoker set search_path='' as $$
begin
  if owl_discussion_private.mutate(p_room,p_item,null,'open',null,null,null)='unavailable' then return null; end if;
  return owl_discussion_private.page(p_room,p_item,null,null);
end $$;
create function public.save_wish_comment(p_room uuid,p_item uuid,p_thread uuid,p_comment uuid,p_body text,p_expected_revision integer)
returns text language sql volatile security invoker set search_path='' as $$
  select owl_discussion_private.mutate(p_room,p_item,p_thread,'comment',p_comment,p_body,p_expected_revision);
$$;
create function public.remove_wish_comment(p_room uuid,p_item uuid,p_thread uuid,p_comment uuid,p_expected_revision integer)
returns text language sql volatile security invoker set search_path='' as $$
  select owl_discussion_private.mutate(p_room,p_item,p_thread,'remove',p_comment,null,p_expected_revision);
$$;
create function public.set_wish_reaction(p_room uuid,p_item uuid,p_thread uuid,p_reaction text)
returns text language sql volatile security invoker set search_path='' as $$
  select owl_discussion_private.mutate(p_room,p_item,p_thread,'reaction',null,p_reaction,null);
$$;
revoke all on all functions in schema owl_discussion_private from public,anon,authenticated,service_role;
revoke all on function public.wish_discussion_page(uuid,uuid,timestamptz,uuid),public.open_wish_discussion(uuid,uuid),public.save_wish_comment(uuid,uuid,uuid,uuid,text,integer),
  public.remove_wish_comment(uuid,uuid,uuid,uuid,integer),public.set_wish_reaction(uuid,uuid,uuid,text) from public,anon,authenticated,service_role;
grant execute on function owl_discussion_private.page(uuid,uuid,timestamptz,uuid),owl_discussion_private.mutate(uuid,uuid,uuid,text,uuid,text,integer),
  public.wish_discussion_page(uuid,uuid,timestamptz,uuid),public.open_wish_discussion(uuid,uuid),public.save_wish_comment(uuid,uuid,uuid,uuid,text,integer),
  public.remove_wish_comment(uuid,uuid,uuid,uuid,integer),public.set_wish_reaction(uuid,uuid,uuid,text) to authenticated;

set local lock_timeout='2s';
alter table public.wishlist_items add column completed_at timestamptz;
comment on column public.wishlist_items.completed_at is 'Server-observed transition to done. NULL if active or completion time is unknown.';

create schema owl_memory_private;
revoke all on schema owl_memory_private from public, anon, authenticated, service_role;
create function owl_memory_private.record_completion() returns trigger
language plpgsql security invoker set search_path='' as $$
begin
 if tg_op='INSERT' then
  -- The existing AFTER INSERT archive guard validates the entire restored row.
  -- All ordinary inserts (including already completed imports) have no observed transition.
  if nullif(current_setting('ourwishlist.trash_restore',true),'') is null then new.completed_at:=null; end if;
 elsif new.done is not true then
  new.completed_at:=null;
 elsif old.done is not true then
  new.completed_at:=clock_timestamp();
 else
  new.completed_at:=old.completed_at;
 end if;
 return new;
end $$;
create trigger owl_record_completion before insert or update on public.wishlist_items
for each row execute function owl_memory_private.record_completion();
revoke all on function owl_memory_private.record_completion() from public, anon, authenticated, service_role;



set local lock_timeout='2s';
set local statement_timeout='30s';
alter table public.wishlist_items add column content_revision uuid;
create schema owl_text_cas_private;
revoke all on schema owl_text_cas_private from public,anon,authenticated,service_role;
create function owl_text_cas_private.stamp_content_revision() returns trigger
language plpgsql security invoker set search_path='' as $$
begin
 if tg_op='INSERT' then
  new.content_revision:=pg_catalog.gen_random_uuid();
 elsif old.content_revision is null or new.room_id is distinct from old.room_id or new.id is distinct from old.id
    or new.text is distinct from old.text or new.description is distinct from old.description then
  new.content_revision:=pg_catalog.gen_random_uuid();
 else
  new.content_revision:=old.content_revision;
 end if;
 return new;
end $$;
revoke all on function owl_text_cas_private.stamp_content_revision() from public,anon,authenticated,service_role;
create trigger owl_stamp_content_revision
before insert or update on public.wishlist_items
for each row execute function owl_text_cas_private.stamp_content_revision();
-- Bounded proof only. Do not copy this backfill blindly onto a busy hosted table.
update public.wishlist_items set content_revision=null where content_revision is null;
alter table public.wishlist_items alter column content_revision set not null;


-- Combined exact snapshot guards.

create or replace function public.move_wish_to_trash(p_room uuid,p_item uuid,p_entry uuid,p_expected jsonb) returns text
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
 -- Existing clients do not include this server-owned metadata. New clients may
 -- send their original token and obtain stronger stale-archive rejection.
 if p_expected ? 'content_revision' and
    (p_expected->'content_revision') is distinct from (current_row->'content_revision')
 then return 'conflict'; end if;
 current_row:=(current_row-array['room_id','id','created_at','completed_at','content_revision']) ||
  jsonb_build_object('description',nullif(current_row->>'description',''),'url',nullif(current_row->>'url',''));
 desired:=(p_expected - 'content_revision') || jsonb_build_object('description',nullif(p_expected->>'description',''),'url',nullif(p_expected->>'url',''));
 if current_row is distinct from desired then return 'conflict'; end if;
 perform set_config('ourwishlist.trash_item',p_item::text,true);
 perform set_config('ourwishlist.trash_entry',p_entry::text,true);
 delete from public.wishlist_items where room_id=p_room and id=p_item returning id into moved;
 perform set_config('ourwishlist.trash_entry',prev_entry,true);
 perform set_config('ourwishlist.trash_item',prev_item,true);
 return case when moved is null then 'unavailable' else 'moved' end;
end $$;



create or replace function owl_trash_private.finish_restore() returns trigger
language plpgsql security definer set search_path='' set timezone='UTC' as $$
begin
 update owl_trash_private.entries a set snapshot=null where a.room_id=new.room_id and a.item_id=new.id
 and a.entry_id=current_setting('ourwishlist.trash_restore',true)::uuid and ((jsonb_build_object('completed_at',null) || a.snapshot)-'content_revision')=(to_jsonb(new)-'content_revision');
 if not found then raise exception 'Stored wish changed; restoration not applied'; end if;
 return null;
end $$;


notify pgrst,'reload schema';
commit;
