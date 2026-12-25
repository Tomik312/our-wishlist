DO $$BEGIN
 IF current_database()<>'owl_exact_stage_local_lab' OR current_setting('owl.exact_stage_local',true) IS DISTINCT FROM 'fixture-only' THEN RAISE EXCEPTION 'local fixture only'; END IF;
END $$;
-- Local reproduction only; metadata from exact Stage schema; no project data.
CREATE SCHEMA auth; CREATE TABLE auth.users(id uuid PRIMARY KEY);
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
GRANT USAGE ON SCHEMA auth TO authenticated,anon,service_role;
CREATE SCHEMA extensions; CREATE EXTENSION pgcrypto WITH SCHEMA extensions;
CREATE SCHEMA owl_trash_private;
CREATE SCHEMA owl_discussion_private;
CREATE SCHEMA owl_memory_private;
CREATE SCHEMA owl_text_cas_private;
CREATE TABLE public.wishlist_members(
 room_id uuid NOT NULL,
 user_id uuid NOT NULL,
 joined_at timestamp with time zone DEFAULT now() NOT NULL
);
ALTER TABLE public.wishlist_members ENABLE ROW LEVEL SECURITY;
CREATE TABLE public.wishlist_rooms(
 id uuid DEFAULT gen_random_uuid() NOT NULL,
 invite_code text NOT NULL,
 created_by uuid NOT NULL,
 created_at timestamp with time zone DEFAULT now() NOT NULL
);
ALTER TABLE public.wishlist_rooms ENABLE ROW LEVEL SECURITY;
CREATE TABLE public.wishlist_profiles(
 user_id uuid NOT NULL,
 telegram_id bigint NOT NULL,
 chat_id bigint NOT NULL,
 display_name text NOT NULL,
 username text,
 photo_url text,
 active_room_id uuid,
 updated_at timestamp with time zone DEFAULT now() NOT NULL
);
ALTER TABLE public.wishlist_profiles ENABLE ROW LEVEL SECURITY;
CREATE TABLE public.wishlist_device_identities(
 user_id uuid NOT NULL,
 telegram_id bigint NOT NULL,
 created_at timestamp with time zone DEFAULT now() NOT NULL,
 updated_at timestamp with time zone DEFAULT now() NOT NULL
);
ALTER TABLE public.wishlist_device_identities ENABLE ROW LEVEL SECURITY;
CREATE TABLE owl_trash_private.entries(
 room_id uuid NOT NULL,
 entry_id uuid NOT NULL,
 item_id uuid NOT NULL,
 deleted_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
 snapshot jsonb
);
ALTER TABLE owl_trash_private.entries ENABLE ROW LEVEL SECURITY;
CREATE TABLE owl_discussion_private.threads(
 id uuid DEFAULT gen_random_uuid() NOT NULL,
 room_id uuid NOT NULL,
 item_id uuid NOT NULL,
 archive_entry uuid
);
ALTER TABLE owl_discussion_private.threads ENABLE ROW LEVEL SECURITY;
CREATE TABLE owl_discussion_private.comments(
 thread_id uuid NOT NULL,
 id uuid NOT NULL,
 author_account bigint,
 body text,
 created_at timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
 revision integer DEFAULT 1 NOT NULL
);
ALTER TABLE owl_discussion_private.comments ENABLE ROW LEVEL SECURITY;
CREATE TABLE owl_discussion_private.reactions(
 thread_id uuid NOT NULL,
 author_account bigint NOT NULL,
 reaction text NOT NULL
);
ALTER TABLE owl_discussion_private.reactions ENABLE ROW LEVEL SECURITY;
CREATE TABLE public.wishlist_items(
 id uuid DEFAULT gen_random_uuid() NOT NULL,
 room_id uuid NOT NULL,
 text text NOT NULL,
 done boolean DEFAULT false NOT NULL,
 url text,
 created_at timestamp with time zone DEFAULT now() NOT NULL,
 description text,
 priority smallint DEFAULT 2 NOT NULL,
 category_id text,
 planned_for date,
 estimated_price_kopecks integer,
 completed_at timestamp with time zone,
 content_revision uuid NOT NULL
);
ALTER TABLE public.wishlist_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.wishlist_members ADD CONSTRAINT wishlist_members_pkey PRIMARY KEY (room_id, user_id);
ALTER TABLE public.wishlist_rooms ADD CONSTRAINT wishlist_rooms_invite_code_key UNIQUE (invite_code);
ALTER TABLE public.wishlist_rooms ADD CONSTRAINT wishlist_rooms_pkey PRIMARY KEY (id);
ALTER TABLE public.wishlist_profiles ADD CONSTRAINT wishlist_profiles_pkey PRIMARY KEY (user_id);
ALTER TABLE public.wishlist_profiles ADD CONSTRAINT wishlist_profiles_telegram_id_key UNIQUE (telegram_id);
ALTER TABLE public.wishlist_device_identities ADD CONSTRAINT wishlist_device_identities_pkey PRIMARY KEY (user_id);
ALTER TABLE owl_trash_private.entries ADD CONSTRAINT entries_pkey PRIMARY KEY (room_id, entry_id);
ALTER TABLE owl_discussion_private.threads ADD CONSTRAINT threads_pkey PRIMARY KEY (id);
ALTER TABLE owl_discussion_private.comments ADD CONSTRAINT comments_body_check CHECK ((((char_length(body) >= 1) AND (char_length(body) <= 1000)) AND (body ~ '[^[:space:]]'::text)));
ALTER TABLE owl_discussion_private.comments ADD CONSTRAINT comments_check CHECK (((body IS NULL) = (author_account IS NULL)));
ALTER TABLE owl_discussion_private.comments ADD CONSTRAINT comments_pkey PRIMARY KEY (thread_id, id);
ALTER TABLE owl_discussion_private.comments ADD CONSTRAINT comments_revision_check CHECK ((revision > 0));
ALTER TABLE owl_discussion_private.reactions ADD CONSTRAINT reactions_pkey PRIMARY KEY (thread_id, author_account);
ALTER TABLE owl_discussion_private.reactions ADD CONSTRAINT reactions_reaction_check CHECK ((reaction = ANY (ARRAY['heart'::text, 'celebrate'::text, 'sparkles'::text])));
ALTER TABLE public.wishlist_items ADD CONSTRAINT wishlist_items_category_id_check CHECK (((category_id IS NULL) OR (category_id = ANY (ARRAY['outdoors'::text, 'food'::text, 'culture'::text, 'creative'::text, 'travel'::text, 'things'::text]))));
ALTER TABLE public.wishlist_items ADD CONSTRAINT wishlist_items_description_length_check CHECK (((description IS NULL) OR (char_length(description) <= 1200)));
ALTER TABLE public.wishlist_items ADD CONSTRAINT wishlist_items_estimated_price_range CHECK (((estimated_price_kopecks IS NULL) OR ((estimated_price_kopecks >= 0) AND (estimated_price_kopecks <= 999999999))));
ALTER TABLE public.wishlist_items ADD CONSTRAINT wishlist_items_pkey PRIMARY KEY (id);
ALTER TABLE public.wishlist_items ADD CONSTRAINT wishlist_items_planned_for_supported CHECK (((planned_for IS NULL) OR ((planned_for >= '0001-01-01'::date) AND (planned_for <= '9999-12-31'::date))));
ALTER TABLE public.wishlist_items ADD CONSTRAINT wishlist_items_priority_check CHECK (((priority >= 1) AND (priority <= 3)));
ALTER TABLE public.wishlist_items ADD CONSTRAINT wishlist_items_text_check CHECK (((char_length(TRIM(BOTH FROM text)) >= 1) AND (char_length(TRIM(BOTH FROM text)) <= 500)));
ALTER TABLE public.wishlist_items ADD CONSTRAINT wishlist_items_url_http_check CHECK (((url IS NULL) OR ((char_length(url) <= 2048) AND (url ~* '^https?://[^/@?#[:space:]]+([/?#][^[:space:]]*)?$'::text))));
ALTER TABLE public.wishlist_members ADD CONSTRAINT wishlist_members_room_id_fkey FOREIGN KEY (room_id) REFERENCES wishlist_rooms(id) ON DELETE CASCADE;
ALTER TABLE public.wishlist_members ADD CONSTRAINT wishlist_members_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;
ALTER TABLE public.wishlist_rooms ADD CONSTRAINT wishlist_rooms_created_by_fkey FOREIGN KEY (created_by) REFERENCES auth.users(id) ON DELETE CASCADE;
ALTER TABLE public.wishlist_profiles ADD CONSTRAINT wishlist_profiles_active_room_id_fkey FOREIGN KEY (active_room_id) REFERENCES wishlist_rooms(id) ON DELETE SET NULL;
ALTER TABLE public.wishlist_profiles ADD CONSTRAINT wishlist_profiles_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;
ALTER TABLE public.wishlist_device_identities ADD CONSTRAINT wishlist_device_identities_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;
ALTER TABLE owl_trash_private.entries ADD CONSTRAINT entries_room_id_fkey FOREIGN KEY (room_id) REFERENCES wishlist_rooms(id) ON DELETE CASCADE;
ALTER TABLE owl_discussion_private.threads ADD CONSTRAINT threads_room_id_archive_entry_fkey FOREIGN KEY (room_id, archive_entry) REFERENCES owl_trash_private.entries(room_id, entry_id) DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE owl_discussion_private.threads ADD CONSTRAINT threads_room_id_fkey FOREIGN KEY (room_id) REFERENCES wishlist_rooms(id) ON DELETE CASCADE;
ALTER TABLE owl_discussion_private.comments ADD CONSTRAINT comments_thread_id_fkey FOREIGN KEY (thread_id) REFERENCES owl_discussion_private.threads(id) ON DELETE CASCADE;
ALTER TABLE owl_discussion_private.reactions ADD CONSTRAINT reactions_thread_id_fkey FOREIGN KEY (thread_id) REFERENCES owl_discussion_private.threads(id) ON DELETE CASCADE;
ALTER TABLE public.wishlist_items ADD CONSTRAINT wishlist_items_room_id_fkey FOREIGN KEY (room_id) REFERENCES wishlist_rooms(id) ON DELETE CASCADE;
SET check_function_bodies=false;
CREATE OR REPLACE FUNCTION owl_trash_private.lock_entry(p_room uuid, p_entry uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare state jsonb;
begin
 if p_entry is null or p_room is null then return null; end if;
 perform 1 from public.wishlist_members m where m.room_id=p_room and m.user_id=auth.uid() for key share;
 if not found then return null; end if;
 perform pg_advisory_xact_lock(hashtextextended('ourwishlist-trash/'||p_room::text||'/'||p_entry::text,0));
 select jsonb_build_object('item',a.item_id,'snapshot',a.snapshot) into state
 from owl_trash_private.entries a where a.room_id=p_room and a.entry_id=p_entry;
 return coalesce(state,'{}'::jsonb);
end $function$;
CREATE OR REPLACE FUNCTION owl_trash_private.read_page(p_room uuid, p_before timestamp with time zone, p_before_id uuid)
 RETURNS TABLE(entry_id uuid, deleted_at timestamp with time zone, title text)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
 select a.entry_id,a.deleted_at,a.snapshot->>'text' from owl_trash_private.entries a
 where a.room_id=p_room and a.snapshot is not null and exists
 (select 1 from public.wishlist_members m where m.room_id=a.room_id and m.user_id=auth.uid())
 and ((p_before is null and p_before_id is null) or
      (p_before is not null and p_before_id is not null and (a.deleted_at,a.entry_id)<(p_before,p_before_id)))
 order by a.deleted_at desc,a.entry_id desc limit 30;
$function$;
CREATE OR REPLACE FUNCTION public.list_wish_trash(p_room uuid, p_before timestamp with time zone DEFAULT NULL::timestamp with time zone, p_before_id uuid DEFAULT NULL::uuid)
 RETURNS TABLE(entry_id uuid, deleted_at timestamp with time zone, title text)
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
 select * from owl_trash_private.read_page(p_room,p_before,p_before_id);
$function$;
CREATE OR REPLACE FUNCTION public.create_wishlist_room()
 RETURNS TABLE(room_id uuid, invite_code text)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  new_room_id uuid;
  new_code text;
  current_user_id uuid := auth.uid();
begin
  if current_user_id is null then
    raise exception 'Сначала войдите в приложение';
  end if;

  loop
    new_code := upper(substr(encode(extensions.gen_random_bytes(8), 'hex'), 1, 10));
    exit when not exists (
      select 1 from public.wishlist_rooms r where r.invite_code = new_code
    );
  end loop;

  insert into public.wishlist_rooms (invite_code, created_by)
  values (new_code, current_user_id)
  returning id into new_room_id;

  insert into public.wishlist_members (room_id, user_id)
  values (new_room_id, current_user_id);

  return query select new_room_id, new_code;
end;
$function$;
CREATE OR REPLACE FUNCTION public.join_wishlist_room(p_invite_code text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  target_room public.wishlist_rooms%rowtype;
  current_user_id uuid := auth.uid();
  current_telegram_id bigint;
  member_count integer;
begin
  if current_user_id is null then
    raise exception 'Сначала войдите в приложение';
  end if;

  select telegram_id into current_telegram_id
  from public.wishlist_device_identities
  where user_id = current_user_id;

  select * into target_room
  from public.wishlist_rooms
  where invite_code = upper(trim(p_invite_code))
  for update;

  if target_room.id is null then
    raise exception 'Неверный код приглашения';
  end if;

  if exists (
    select 1 from public.wishlist_members
    where room_id = target_room.id and user_id = current_user_id
  ) then
    return target_room.id;
  end if;

  if current_telegram_id is not null and exists (
    select 1
    from public.wishlist_members m
    left join public.wishlist_profiles p on p.user_id = m.user_id
    left join public.wishlist_device_identities d on d.user_id = m.user_id
    where m.room_id = target_room.id
      and coalesce(d.telegram_id, p.telegram_id) = current_telegram_id
  ) then
    insert into public.wishlist_members (room_id, user_id)
    values (target_room.id, current_user_id)
    on conflict (room_id, user_id) do nothing;
    return target_room.id;
  end if;

  select count(distinct coalesce(d.telegram_id::text, p.telegram_id::text, 'uid:' || m.user_id::text))
    into member_count
  from public.wishlist_members m
  left join public.wishlist_profiles p on p.user_id = m.user_id
  left join public.wishlist_device_identities d on d.user_id = m.user_id
  where m.room_id = target_room.id;

  if member_count >= 2 then
    raise exception 'В этом списке уже два участника';
  end if;

  insert into public.wishlist_members (room_id, user_id)
  values (target_room.id, current_user_id);

  return target_room.id;
end;
$function$;
CREATE OR REPLACE FUNCTION owl_trash_private.capture_move()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
 SET "TimeZone" TO 'UTC'
AS $function$
begin
 insert into owl_trash_private.entries(room_id,entry_id,item_id,snapshot)
 values(old.room_id,current_setting('ourwishlist.trash_entry',true)::uuid,old.id,to_jsonb(old));
 return null;
end $function$;
CREATE OR REPLACE FUNCTION public.restore_trashed_wish(p_room uuid, p_entry uuid)
 RETURNS text
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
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
end $function$;
CREATE OR REPLACE FUNCTION public.wish_trash_available(p_room uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
 select exists (select 1 from public.wishlist_members m where m.room_id=p_room and m.user_id=auth.uid());
$function$;
CREATE OR REPLACE FUNCTION owl_discussion_private.bind_incarnation()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
end $function$;
CREATE OR REPLACE FUNCTION public.wish_discussion_page(p_room uuid, p_item uuid, p_before timestamp with time zone DEFAULT NULL::timestamp with time zone, p_before_id uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  select owl_discussion_private.page(p_room,p_item,p_before,p_before_id);
$function$;
CREATE OR REPLACE FUNCTION public.remove_wish_comment(p_room uuid, p_item uuid, p_thread uuid, p_comment uuid, p_expected_revision integer)
 RETURNS text
 LANGUAGE sql
 SET search_path TO ''
AS $function$
  select owl_discussion_private.mutate(p_room,p_item,p_thread,'remove',p_comment,null,p_expected_revision);
$function$;
CREATE OR REPLACE FUNCTION owl_discussion_private.page(p_room uuid, p_item uuid, p_before timestamp with time zone, p_before_id uuid)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
$function$;
CREATE OR REPLACE FUNCTION owl_discussion_private.mutate(p_room uuid, p_item uuid, token uuid, action text, entry uuid, p_value text, expected integer)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
end $function$;
CREATE OR REPLACE FUNCTION public.open_wish_discussion(p_room uuid, p_item uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
begin
  if owl_discussion_private.mutate(p_room,p_item,null,'open',null,null,null)='unavailable' then return null; end if;
  return owl_discussion_private.page(p_room,p_item,null,null);
end $function$;
CREATE OR REPLACE FUNCTION public.save_wish_comment(p_room uuid, p_item uuid, p_thread uuid, p_comment uuid, p_body text, p_expected_revision integer)
 RETURNS text
 LANGUAGE sql
 SET search_path TO ''
AS $function$
  select owl_discussion_private.mutate(p_room,p_item,p_thread,'comment',p_comment,p_body,p_expected_revision);
$function$;
CREATE OR REPLACE FUNCTION public.set_wish_reaction(p_room uuid, p_item uuid, p_thread uuid, p_reaction text)
 RETURNS text
 LANGUAGE sql
 SET search_path TO ''
AS $function$
  select owl_discussion_private.mutate(p_room,p_item,p_thread,'reaction',null,p_reaction,null);
$function$;
CREATE OR REPLACE FUNCTION owl_memory_private.record_completion()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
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
end $function$;
CREATE OR REPLACE FUNCTION owl_text_cas_private.stamp_content_revision()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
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
end $function$;
CREATE OR REPLACE FUNCTION public.move_wish_to_trash(p_room uuid, p_item uuid, p_entry uuid, p_expected jsonb)
 RETURNS text
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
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
end $function$;
CREATE OR REPLACE FUNCTION owl_trash_private.finish_restore()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
 SET "TimeZone" TO 'UTC'
AS $function$
begin
 update owl_trash_private.entries a set snapshot=null where a.room_id=new.room_id and a.item_id=new.id
 and a.entry_id=current_setting('ourwishlist.trash_restore',true)::uuid and ((jsonb_build_object('completed_at',null) || a.snapshot)-'content_revision')=(to_jsonb(new)-'content_revision');
 if not found then raise exception 'Stored wish changed; restoration not applied'; end if;
 return null;
end $function$;

CREATE POLICY "Users can read own membership" ON public.wishlist_members FOR SELECT TO authenticated USING ((user_id = ( SELECT auth.uid() AS uid))) ;
CREATE POLICY "Members can read their rooms" ON public.wishlist_rooms FOR SELECT TO authenticated USING ((EXISTS ( SELECT 1
   FROM wishlist_members m
  WHERE ((m.room_id = wishlist_rooms.id) AND (m.user_id = ( SELECT auth.uid() AS uid)))))) ;
CREATE POLICY "Members can delete room items" ON public.wishlist_items FOR DELETE TO authenticated USING ((EXISTS ( SELECT 1
   FROM wishlist_members m
  WHERE ((m.room_id = wishlist_items.room_id) AND (m.user_id = ( SELECT auth.uid() AS uid)))))) ;
CREATE POLICY "Members can update room items" ON public.wishlist_items FOR UPDATE TO authenticated USING ((EXISTS ( SELECT 1
   FROM wishlist_members m
  WHERE ((m.room_id = wishlist_items.room_id) AND (m.user_id = ( SELECT auth.uid() AS uid)))))) WITH CHECK ((EXISTS ( SELECT 1
   FROM wishlist_members m
  WHERE ((m.room_id = wishlist_items.room_id) AND (m.user_id = ( SELECT auth.uid() AS uid))))));
CREATE POLICY "Members can add room items" ON public.wishlist_items FOR INSERT TO authenticated  WITH CHECK ((EXISTS ( SELECT 1
   FROM wishlist_members m
  WHERE ((m.room_id = wishlist_items.room_id) AND (m.user_id = ( SELECT auth.uid() AS uid))))));
CREATE POLICY "Members can read room items" ON public.wishlist_items FOR SELECT TO authenticated USING ((EXISTS ( SELECT 1
   FROM wishlist_members m
  WHERE ((m.room_id = wishlist_items.room_id) AND (m.user_id = ( SELECT auth.uid() AS uid)))))) ;
CREATE TRIGGER owl_explicit_trash_move AFTER DELETE ON public.wishlist_items FOR EACH ROW WHEN (((current_setting('ourwishlist.trash_item'::text, true) = (old.id)::text) AND (NULLIF(current_setting('ourwishlist.trash_entry'::text, true), ''::text) IS NOT NULL))) EXECUTE FUNCTION owl_trash_private.capture_move();
CREATE TRIGGER owl_explicit_trash_restore AFTER INSERT ON public.wishlist_items FOR EACH ROW WHEN ((NULLIF(current_setting('ourwishlist.trash_restore'::text, true), ''::text) IS NOT NULL)) EXECUTE FUNCTION owl_trash_private.finish_restore();
CREATE TRIGGER owl_record_completion BEFORE INSERT OR UPDATE ON public.wishlist_items FOR EACH ROW EXECUTE FUNCTION owl_memory_private.record_completion();
CREATE TRIGGER owl_stamp_content_revision BEFORE INSERT OR UPDATE ON public.wishlist_items FOR EACH ROW EXECUTE FUNCTION owl_text_cas_private.stamp_content_revision();
CREATE TRIGGER zz_discussion_archive AFTER DELETE ON public.wishlist_items FOR EACH ROW EXECUTE FUNCTION owl_discussion_private.bind_incarnation();
CREATE TRIGGER zz_discussion_rekey AFTER UPDATE OF id, room_id ON public.wishlist_items FOR EACH ROW WHEN (((old.id IS DISTINCT FROM new.id) OR (old.room_id IS DISTINCT FROM new.room_id))) EXECUTE FUNCTION owl_discussion_private.bind_incarnation();
CREATE TRIGGER zz_discussion_restore AFTER INSERT ON public.wishlist_items FOR EACH ROW WHEN ((NULLIF(current_setting('ourwishlist.trash_restore'::text, true), ''::text) IS NOT NULL)) EXECUTE FUNCTION owl_discussion_private.bind_incarnation();
REVOKE ALL ON FUNCTION owl_trash_private.lock_entry(uuid,uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION owl_trash_private.lock_entry(uuid,uuid) TO authenticated;
REVOKE ALL ON FUNCTION owl_trash_private.read_page(uuid,timestamp with time zone,uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION owl_trash_private.read_page(uuid,timestamp with time zone,uuid) TO authenticated;
REVOKE ALL ON FUNCTION public.list_wish_trash(uuid,timestamp with time zone,uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.list_wish_trash(uuid,timestamp with time zone,uuid) TO authenticated;
REVOKE ALL ON FUNCTION public.create_wishlist_room() FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.create_wishlist_room() TO anon;
GRANT EXECUTE ON FUNCTION public.create_wishlist_room() TO authenticated;
GRANT EXECUTE ON FUNCTION public.create_wishlist_room() TO service_role;
REVOKE ALL ON FUNCTION public.join_wishlist_room(text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.join_wishlist_room(text) TO anon;
GRANT EXECUTE ON FUNCTION public.join_wishlist_room(text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.join_wishlist_room(text) TO service_role;
REVOKE ALL ON FUNCTION owl_trash_private.capture_move() FROM PUBLIC,anon,authenticated,service_role;

REVOKE ALL ON FUNCTION public.restore_trashed_wish(uuid,uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.restore_trashed_wish(uuid,uuid) TO authenticated;
REVOKE ALL ON FUNCTION public.wish_trash_available(uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.wish_trash_available(uuid) TO authenticated;
REVOKE ALL ON FUNCTION owl_discussion_private.bind_incarnation() FROM PUBLIC,anon,authenticated,service_role;

REVOKE ALL ON FUNCTION public.wish_discussion_page(uuid,uuid,timestamp with time zone,uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.wish_discussion_page(uuid,uuid,timestamp with time zone,uuid) TO authenticated;
REVOKE ALL ON FUNCTION public.remove_wish_comment(uuid,uuid,uuid,uuid,integer) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.remove_wish_comment(uuid,uuid,uuid,uuid,integer) TO authenticated;
REVOKE ALL ON FUNCTION owl_discussion_private.page(uuid,uuid,timestamp with time zone,uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION owl_discussion_private.page(uuid,uuid,timestamp with time zone,uuid) TO authenticated;
REVOKE ALL ON FUNCTION owl_discussion_private.mutate(uuid,uuid,uuid,text,uuid,text,integer) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION owl_discussion_private.mutate(uuid,uuid,uuid,text,uuid,text,integer) TO authenticated;
REVOKE ALL ON FUNCTION public.open_wish_discussion(uuid,uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.open_wish_discussion(uuid,uuid) TO authenticated;
REVOKE ALL ON FUNCTION public.save_wish_comment(uuid,uuid,uuid,uuid,text,integer) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.save_wish_comment(uuid,uuid,uuid,uuid,text,integer) TO authenticated;
REVOKE ALL ON FUNCTION public.set_wish_reaction(uuid,uuid,uuid,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.set_wish_reaction(uuid,uuid,uuid,text) TO authenticated;
REVOKE ALL ON FUNCTION owl_memory_private.record_completion() FROM PUBLIC,anon,authenticated,service_role;

REVOKE ALL ON FUNCTION owl_text_cas_private.stamp_content_revision() FROM PUBLIC,anon,authenticated,service_role;

REVOKE ALL ON FUNCTION public.move_wish_to_trash(uuid,uuid,uuid,jsonb) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.move_wish_to_trash(uuid,uuid,uuid,jsonb) TO authenticated;
REVOKE ALL ON FUNCTION owl_trash_private.finish_restore() FROM PUBLIC,anon,authenticated,service_role;

GRANT USAGE ON SCHEMA owl_discussion_private,owl_trash_private TO authenticated;
GRANT SELECT ON public.wishlist_rooms,public.wishlist_members TO authenticated;
GRANT SELECT,INSERT,UPDATE,DELETE ON public.wishlist_items TO authenticated;
GRANT ALL ON public.wishlist_rooms,public.wishlist_members,public.wishlist_items,public.wishlist_device_identities,public.wishlist_profiles TO service_role;
CREATE SCHEMA owl_app_gate_private;
CREATE TABLE owl_app_gate_private.policy(singleton boolean primary key,stage_ref text NOT NULL,mode text NOT NULL,channel_id bigint,generation bigint NOT NULL,freshness_ms integer NOT NULL);
INSERT INTO owl_app_gate_private.policy VALUES(true,'sjdypwutolbovmjkmcas','locked',NULL,1,300000);
CREATE TABLE owl_app_gate_private.fixture_leases(user_id uuid PRIMARY KEY, expires timestamptz NOT NULL);
CREATE FUNCTION owl_app_gate_private.has_admission() RETURNS boolean LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path=''
AS $$SELECT EXISTS(SELECT 1 FROM owl_app_gate_private.policy p JOIN owl_app_gate_private.fixture_leases l ON l.user_id=auth.uid() WHERE p.mode='required' AND l.expires>clock_timestamp())$$;
REVOKE ALL ON FUNCTION owl_app_gate_private.has_admission() FROM PUBLIC,anon,service_role;
GRANT USAGE ON SCHEMA owl_app_gate_private TO authenticated;
GRANT EXECUTE ON FUNCTION owl_app_gate_private.has_admission() TO authenticated;
INSERT INTO auth.users VALUES('00000000-0000-4000-8000-000000000099');

CREATE UNIQUE INDEX owl_discussion_archive ON owl_discussion_private.threads USING btree (room_id, archive_entry) WHERE (archive_entry IS NOT NULL);
CREATE UNIQUE INDEX owl_discussion_active ON owl_discussion_private.threads USING btree (room_id, item_id) WHERE (archive_entry IS NULL);
CREATE INDEX owl_trash_room_page ON owl_trash_private.entries USING btree (room_id, deleted_at DESC, entry_id DESC) WHERE (snapshot IS NOT NULL);
CREATE INDEX owl_discussion_page ON owl_discussion_private.comments USING btree (thread_id, created_at DESC, id DESC) WHERE (body IS NOT NULL);
