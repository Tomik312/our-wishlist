-- SEPARATE APPROVAL REQUIRED: restoring baseline removes new app admission restrictions.
-- ISOLATED STAGING ONLY (sjdypwutolbovmjkmcas). Never run automatically on error.
-- Lock current private gate BEFORE approved reversal. No rows deleted, identity, diagnostics,
-- auth untouched. Realtime publication and dashboard channel setting not changed.
BEGIN;
SET LOCAL lock_timeout='2s';
SET LOCAL statement_timeout='15s';
DO $guard$
DECLARE row record; actual text;
BEGIN
 IF to_regclass('owl_app_gate_private.policy') IS NULL OR NOT EXISTS
    (SELECT 1 FROM owl_app_gate_private.policy WHERE singleton AND stage_ref='sjdypwutolbovmjkmcas' AND mode='locked' AND channel_id IS NULL) THEN
  RAISE EXCEPTION 'Stage-only locked rollback prerequisite';
 END IF;
 FOR row IN SELECT * FROM (VALUES
    ('public.wish_trash_available(uuid)','5cbd97bd7be73b81fb21fa8b4525f3cd','authenticated=X/postgres|postgres=X/postgres',false),
    ('public.open_wish_discussion(uuid, uuid)','e352a426784dd67ee8142ce2042c0277','authenticated=X/postgres|postgres=X/postgres',false),
    ('public.save_wish_comment(uuid, uuid, uuid, uuid, text, integer)','6ff4ab9a09ab4b841b77adf1fb73ca81','authenticated=X/postgres|postgres=X/postgres',false),
    ('public.set_wish_reaction(uuid, uuid, uuid, text)','2f75294bbd1906c0fca7f656125cfe79','authenticated=X/postgres|postgres=X/postgres',false),
    ('owl_trash_private.finish_restore()','49de3622c545dd7caff85353af05424d','postgres=X/postgres',true),
    ('owl_trash_private.lock_entry(uuid, uuid)','ab47b0356b7a83e0dc35ab5d6a95102c','authenticated=X/postgres|postgres=X/postgres',true),
    ('owl_trash_private.read_page(uuid, timestamp with time zone, uuid)','68ce751db634f445721a14398ada8844','authenticated=X/postgres|postgres=X/postgres',true),
    ('public.list_wish_trash(uuid, timestamp with time zone, uuid)','328f7173631a96bcc957f38758bad0f4','authenticated=X/postgres|postgres=X/postgres',false),
    ('owl_trash_private.capture_move()','88c544092052e8ea4fae433363463f4d','postgres=X/postgres',true),
    ('public.restore_trashed_wish(uuid, uuid)','c10a73029b8ab2415c1bb63685122021','authenticated=X/postgres|postgres=X/postgres',false),
    ('public.wish_discussion_page(uuid, uuid, timestamp with time zone, uuid)','bc139717710605890a41a6e91a28d36e','authenticated=X/postgres|postgres=X/postgres',false),
    ('public.remove_wish_comment(uuid, uuid, uuid, uuid, integer)','3d99d007db3b987b4c60802599b6680b','authenticated=X/postgres|postgres=X/postgres',false),
    ('owl_discussion_private.page(uuid, uuid, timestamp with time zone, uuid)','993330f8a48a67220b1a086cca314414','authenticated=X/postgres|postgres=X/postgres',true),
    ('owl_discussion_private.mutate(uuid, uuid, uuid, text, uuid, text, integer)','83a52a1ba5d54801bf24060cc9968388','authenticated=X/postgres|postgres=X/postgres',true),
    ('public.move_wish_to_trash(uuid, uuid, uuid, jsonb)','63efbff112928e3b6cfbdeb86ef76d3e','authenticated=X/postgres|postgres=X/postgres',false),
    ('public.create_wishlist_room()','225a1b52f72d334c30da1bc7ac4b5ce2','authenticated=X/postgres|postgres=X/postgres',true),
    ('public.join_wishlist_room(text)','8c9cd8cd43d1c617657898ee9b46d425','authenticated=X/postgres|postgres=X/postgres',true),
    ('public.owl_app_gate_snapshot(uuid)','e8e01811ccdf4a1827aca59f953a9c28','authenticated=X/postgres|postgres=X/postgres',false)
 ) AS fingerprints(signature,expected,expected_acl,expected_definer)
 LOOP
  SELECT md5(pg_get_functiondef(to_regprocedure(row.signature))) INTO actual;
  IF actual IS DISTINCT FROM row.expected THEN RAISE EXCEPTION 'Patched Stage function drift: %',row.signature; END IF;
  IF NOT EXISTS(SELECT 1 FROM pg_proc p WHERE p.oid=to_regprocedure(row.signature)
    AND pg_get_userbyid(p.proowner)='postgres' AND p.prosecdef=row.expected_definer
    AND (SELECT string_agg(a::text,'|' ORDER BY a::text) FROM unnest(p.proacl)a)=row.expected_acl)
  THEN RAISE EXCEPTION 'Patched Stage ACL/ownership drift: %',row.signature; END IF;
 END LOOP;
 FOR row IN SELECT * FROM (VALUES
    ('public.wishlist_rooms','owl_strict_channel_rooms','0a60322bdd11874a14a5734ae5191aae'),
    ('public.wishlist_members','owl_strict_channel_members','0a60322bdd11874a14a5734ae5191aae'),
    ('public.wishlist_items','owl_strict_channel_items','0a60322bdd11874a14a5734ae5191aae')
 ) AS policies(relation,name,expected)
 LOOP
  SELECT md5(cmd||':'||coalesce(qual,'')||':'||coalesce(with_check,'')) INTO actual FROM pg_policies
  WHERE schemaname||'.'||tablename=row.relation AND policyname=row.name AND permissive='RESTRICTIVE' AND roles=ARRAY['authenticated'::name];
  IF actual IS DISTINCT FROM row.expected THEN RAISE EXCEPTION 'Patched Stage policy drift: %',row.name; END IF;
 END LOOP;
END $guard$;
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
-- Original ACLs were owner+anon+authenticated+service_role, not PUBLIC. Other exact ACLs never changed.
REVOKE ALL ON FUNCTION public.create_wishlist_room(),public.join_wishlist_room(text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.create_wishlist_room(),public.join_wishlist_room(text) TO anon,authenticated,service_role;
DROP POLICY owl_strict_channel_rooms ON public.wishlist_rooms;
DROP POLICY owl_strict_channel_members ON public.wishlist_members;
DROP POLICY owl_strict_channel_items ON public.wishlist_items;
DROP FUNCTION public.owl_app_gate_snapshot(uuid);
NOTIFY pgrst,'reload schema';
COMMIT;
-- Publication rollback (NEVER bundled): original Stage inventory recorded
-- supabase_realtime includes public.wishlist_items, all 13 columns, no rowfilter.
-- Only after separate approval and exact current catalog review, restore that table
-- with ALTER PUBLICATION supabase_realtime ADD TABLE public.wishlist_items if absent.
-- Dashboard private/public Realtime channels setting restore only after separate approval.

