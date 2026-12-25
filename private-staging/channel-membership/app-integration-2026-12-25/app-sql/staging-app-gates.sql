
-- Exact current isolated Stage functions, not PR155 replacement, preserve bodies and ACLs.
-- Apply ONLY through approved Staging project selector sjdypwutolbovmjkmcas. No production.
BEGIN;
SET LOCAL lock_timeout='2s';
SET LOCAL statement_timeout='15s';
DO $pre$
DECLARE row record; actual text;
BEGIN
 IF to_regclass('owl_app_gate_private.policy') IS NULL OR to_regprocedure('owl_app_gate_private.has_admission()') IS NULL THEN
  RAISE EXCEPTION 'Stage identity gate prerequisite missing';
 END IF;
 IF (SELECT count(*) FROM owl_app_gate_private.policy)<>1 OR NOT EXISTS
    (SELECT 1 FROM owl_app_gate_private.policy WHERE stage_ref='sjdypwutolbovmjkmcas' AND mode='locked') THEN
  RAISE EXCEPTION 'Stage-only locked policy required';
 END IF;
 IF (SELECT count(*) FROM auth.users)<>1 THEN RAISE EXCEPTION 'Unexpected Stage Auth count'; END IF;
 IF EXISTS(SELECT 1 FROM public.wishlist_rooms) OR EXISTS(SELECT 1 FROM public.wishlist_members)
   OR EXISTS(SELECT 1 FROM public.wishlist_items) OR EXISTS(SELECT 1 FROM public.wishlist_profiles)
   OR EXISTS(SELECT 1 FROM public.wishlist_device_identities) OR EXISTS(SELECT 1 FROM owl_trash_private.entries)
   OR EXISTS(SELECT 1 FROM owl_discussion_private.threads) OR EXISTS(SELECT 1 FROM owl_discussion_private.comments)
   OR EXISTS(SELECT 1 FROM owl_discussion_private.reactions)
 THEN RAISE EXCEPTION 'Unexpected app data: refuse preflight'; END IF;
 FOR row IN SELECT * FROM (VALUES
    ('owl_trash_private.lock_entry(uuid,uuid)','522ff66c38cd8343ca89ffb3b530b96c','authenticated=X/postgres|postgres=X/postgres',true),
    ('owl_trash_private.read_page(uuid,timestamp with time zone,uuid)','3648dbd415c340d47532f35adc4017e3','authenticated=X/postgres|postgres=X/postgres',true),
    ('public.list_wish_trash(uuid,timestamp with time zone,uuid)','be9c18d67ff50ff515500aca6717c196','authenticated=X/postgres|postgres=X/postgres',false),
    ('public.create_wishlist_room()','fa0e23cc15b077856fd68a9954a1e52f','anon=X/postgres|authenticated=X/postgres|postgres=X/postgres|service_role=X/postgres',true),
    ('public.join_wishlist_room(text)','164ee97d6b31f69766dd759abe6edc13','anon=X/postgres|authenticated=X/postgres|postgres=X/postgres|service_role=X/postgres',true),
    ('owl_trash_private.capture_move()','aeecdae4b0464454647eba13320cbe16','postgres=X/postgres',true),
    ('public.restore_trashed_wish(uuid,uuid)','1d3701f056e619770f6fa4ffd5e5cfc4','authenticated=X/postgres|postgres=X/postgres',false),
    ('public.wish_trash_available(uuid)','c5e5f0e8338a2e935066b4f728beda9b','authenticated=X/postgres|postgres=X/postgres',false),
    ('owl_discussion_private.bind_incarnation()','cc0421ac712676b59136b80742a3618f','postgres=X/postgres',true),
    ('public.wish_discussion_page(uuid,uuid,timestamp with time zone,uuid)','5ec1117c5b44f0c1c6d8ff305b36f9ad','authenticated=X/postgres|postgres=X/postgres',false),
    ('public.remove_wish_comment(uuid,uuid,uuid,uuid,integer)','0f6a09083655c5bd14b75ae9a4d907d3','authenticated=X/postgres|postgres=X/postgres',false),
    ('owl_discussion_private.page(uuid,uuid,timestamp with time zone,uuid)','9ed69233c39eb1193bd67ffc0c9a2d03','authenticated=X/postgres|postgres=X/postgres',true),
    ('owl_discussion_private.mutate(uuid,uuid,uuid,text,uuid,text,integer)','0251469096b95db7042e5f184541d595','authenticated=X/postgres|postgres=X/postgres',true),
    ('public.open_wish_discussion(uuid,uuid)','f60be8639567534b22db09fe3f40f4aa','authenticated=X/postgres|postgres=X/postgres',false),
    ('public.save_wish_comment(uuid,uuid,uuid,uuid,text,integer)','943d9c5421957dbf81b45945858312bc','authenticated=X/postgres|postgres=X/postgres',false),
    ('public.set_wish_reaction(uuid,uuid,uuid,text)','ccb84f3f2c03345e6b54e824516a6812','authenticated=X/postgres|postgres=X/postgres',false),
    ('owl_memory_private.record_completion()','90dff1185297660a3c4fdc9ffd0948ae','postgres=X/postgres',false),
    ('owl_text_cas_private.stamp_content_revision()','5e3d6afdbf1b94cbcc7d5239e50a13c1','postgres=X/postgres',false),
    ('public.move_wish_to_trash(uuid,uuid,uuid,jsonb)','f90d9536c05315bff4699884dd7854e0','authenticated=X/postgres|postgres=X/postgres',false),
    ('owl_trash_private.finish_restore()','888ab2ef5a5dada92d68088d0ecdcfe3','postgres=X/postgres',true)
 ) AS fingerprints(signature,expected,expected_acl,expected_definer)
 LOOP
  SELECT md5(pg_get_functiondef(to_regprocedure(row.signature))) INTO actual;
  IF actual IS DISTINCT FROM row.expected THEN RAISE EXCEPTION 'Stage function drift: %',row.signature; END IF;
  IF NOT EXISTS(SELECT 1 FROM pg_proc p WHERE p.oid=to_regprocedure(row.signature)
    AND pg_get_userbyid(p.proowner)='postgres' AND p.prosecdef=row.expected_definer
    AND (SELECT string_agg(a::text,'|' ORDER BY a::text) FROM unnest(p.proacl) a)=row.expected_acl)
  THEN RAISE EXCEPTION 'Stage routine ACL/ownership drift: %',row.signature; END IF;
 END LOOP;
 IF (SELECT count(*) FROM pg_policies WHERE schemaname='public' AND tablename IN ('wishlist_rooms','wishlist_members','wishlist_items'))<>6
 OR EXISTS(SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename IN ('wishlist_rooms','wishlist_members','wishlist_items')
    AND (permissive<>'PERMISSIVE' OR roles<>ARRAY['authenticated'::name])) THEN
  RAISE EXCEPTION 'Stage policies changed';
 END IF;
 FOR row IN SELECT * FROM (VALUES
    ('public.wishlist_items:Members can add room items','50cbc2f9261630a90c17427f9ebad2b0'),
    ('public.wishlist_items:Members can delete room items','3f462f07b72c3dea2bcafb852df8f6c3'),
    ('public.wishlist_items:Members can read room items','b51e60250a6c83172de6bbd902602606'),
    ('public.wishlist_items:Members can update room items','a3e07a675d61ffb5b532f2ee4abea0c4'),
    ('public.wishlist_members:Users can read own membership','f099db6bcd2ccf5be234c30d9a739fd9'),
    ('public.wishlist_rooms:Members can read their rooms','2b1acd2110a64b38cadc0a327ef7d6a8')
 ) AS policies(signature,expected)
 LOOP
  SELECT md5(cmd||':'||coalesce(qual,'')||':'||coalesce(with_check,'')) INTO actual FROM pg_policies
   WHERE schemaname||'.'||tablename||':'||policyname=row.signature;
  IF actual IS DISTINCT FROM row.expected THEN RAISE EXCEPTION 'Stage exact policy drift: %',row.signature; END IF;
 END LOOP;
 FOR row IN SELECT * FROM (VALUES ('public.wishlist_rooms'),('public.wishlist_members'),('public.wishlist_items'),
 ('public.wishlist_profiles'),('public.wishlist_device_identities'),('owl_trash_private.entries'),('owl_discussion_private.threads'),
 ('owl_discussion_private.comments'),('owl_discussion_private.reactions')) AS rels(name)
 LOOP
  IF NOT EXISTS(SELECT 1 FROM pg_class WHERE oid=to_regclass(row.name) AND relrowsecurity AND NOT relforcerowsecurity AND pg_get_userbyid(relowner)='postgres')
    OR has_table_privilege('anon',row.name,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER') THEN
   RAISE EXCEPTION 'Stage RLS/ACL drift: %',row.name;
  END IF;
 END LOOP;
 IF NOT has_table_privilege('authenticated','public.wishlist_members','SELECT') OR NOT has_table_privilege('authenticated','public.wishlist_rooms','SELECT')
   OR EXISTS(SELECT 1 FROM unnest(ARRAY['SELECT','INSERT','UPDATE','DELETE']) p WHERE NOT has_table_privilege('authenticated','public.wishlist_items',p))
   OR has_table_privilege('authenticated','public.wishlist_members','INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
   OR has_table_privilege('authenticated','public.wishlist_rooms','INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
   OR has_table_privilege('authenticated','public.wishlist_items','TRUNCATE,REFERENCES,TRIGGER')
   OR EXISTS(SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE c.relkind IN ('r','v','m','f','p') AND n.nspname IN ('public','owl_trash_private','owl_discussion_private','owl_memory_private','owl_text_cas_private') 
     AND c.relname NOT IN ('wishlist_rooms','wishlist_members','wishlist_items')
     AND has_table_privilege('authenticated',c.oid,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER'))
 THEN RAISE EXCEPTION 'Stage data privileges drift'; END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_proc WHERE oid=to_regprocedure('owl_app_gate_private.has_admission()')
      AND prosecdef AND provolatile='v' AND pg_get_userbyid(proowner)='postgres')
    OR NOT has_function_privilege('authenticated','owl_app_gate_private.has_admission()','EXECUTE')
    OR has_function_privilege('anon','owl_app_gate_private.has_admission()','EXECUTE') THEN RAISE EXCEPTION 'Gate predicate ACL/owner drift'; END IF;
 IF EXISTS (SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND p.prokind='f'
   AND NOT EXISTS(SELECT 1 FROM unnest(ARRAY['public.owner_enrollment_proof_cancel(text)','public.list_wish_trash(uuid,timestamp with time zone,uuid)','public.create_wishlist_room()','public.join_wishlist_room(text)','public.restore_trashed_wish(uuid,uuid)','public.wish_trash_available(uuid)','public.wish_discussion_page(uuid,uuid,timestamp with time zone,uuid)','public.remove_wish_comment(uuid,uuid,uuid,uuid,integer)','public.open_wish_discussion(uuid,uuid)','public.save_wish_comment(uuid,uuid,uuid,uuid,text,integer)','public.set_wish_reaction(uuid,uuid,uuid,text)','public.move_wish_to_trash(uuid,uuid,uuid,jsonb)','public.owner_enrollment_proof_create(text,text,uuid,uuid,text,bigint,bigint,text,text,text)','public.owner_enrollment_proof_consume(text,text,uuid,uuid)','public.owner_enrollment_proof_finish(text,text,uuid,uuid,text,text,bigint,bigint)','public.owner_native_gate_observe(uuid,uuid,uuid,uuid,text,text,bigint,bigint)','public.owner_native_gate_probe(uuid,uuid,uuid,uuid,text,text,bigint,bigint)','public.owl_stage_member_cleanup()','public.owl_stage_member_begin(text,bigint,bigint,text,text)','public.owl_stage_member_consume(text,bigint,bigint,uuid,text)','public.owl_stage_member_claim(text,bigint,bigint,uuid,text)','public.owl_app_gate_bind(uuid,uuid,bigint,text,bigint)','public.owl_app_gate_reserve(uuid,uuid,bigint,bigint,bigint,integer,integer)','public.owl_app_gate_finish(uuid,uuid,bigint,bigint,bigint,integer,uuid,bigint,bigint,text,bigint)','public.owl_app_gate_status(uuid,uuid,bigint,bigint,integer)']) s(signature) WHERE to_regprocedure(s.signature)=p.oid))
   OR (SELECT count(*) FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname IN ('owl_trash_private','owl_discussion_private','owl_memory_private','owl_text_cas_private'))<>9
 THEN RAISE EXCEPTION 'Unexpected app/public routine inventory'; END IF;
 IF (SELECT count(*) FROM pg_trigger t WHERE NOT t.tgisinternal AND t.tgrelid IN
  ('public.wishlist_members'::regclass,'public.wishlist_rooms'::regclass,'public.wishlist_items'::regclass,'public.wishlist_profiles'::regclass,'public.wishlist_device_identities'::regclass))<>7
 THEN RAISE EXCEPTION 'Stage trigger inventory drift'; END IF;
 FOR row IN SELECT * FROM (VALUES
    ('owl_explicit_trash_move','56577415d899926192eddd61585ead77'),
    ('owl_explicit_trash_restore','c32b8bff9c0eaf958bcfbbdc43271da8'),
    ('owl_record_completion','8662c1a2cef95bed57a6adb6cc1aeeb3'),
    ('owl_stamp_content_revision','4b3105bb3b957bea965f15569e30b021'),
    ('zz_discussion_archive','0088d25a8af877eb8182aa8d81719015'),
    ('zz_discussion_rekey','e94367a16d7918dc32f1c07e047957fd'),
    ('zz_discussion_restore','6bd8cb60e4ca9dbafd0cb5fa4bd2bda6')
 ) AS triggers(name,expected)
 LOOP
  SELECT md5(pg_get_triggerdef(t.oid)) INTO actual FROM pg_trigger t WHERE t.tgrelid='public.wishlist_items'::regclass AND tgname=row.name AND t.tgenabled='O';
  IF actual IS DISTINCT FROM row.expected THEN RAISE EXCEPTION 'Stage trigger drift: %',row.name; END IF;
 END LOOP;
 IF to_regprocedure('public.owl_app_gate_snapshot(uuid)') IS NOT NULL THEN RAISE EXCEPTION 'Snapshot RPC already exists'; END IF;
END $pre$;

CREATE POLICY owl_strict_channel_rooms ON public.wishlist_rooms AS RESTRICTIVE FOR ALL TO authenticated
 USING((SELECT owl_app_gate_private.has_admission())) WITH CHECK((SELECT owl_app_gate_private.has_admission()));
CREATE POLICY owl_strict_channel_members ON public.wishlist_members AS RESTRICTIVE FOR ALL TO authenticated
 USING((SELECT owl_app_gate_private.has_admission())) WITH CHECK((SELECT owl_app_gate_private.has_admission()));
CREATE POLICY owl_strict_channel_items ON public.wishlist_items AS RESTRICTIVE FOR ALL TO authenticated
 USING((SELECT owl_app_gate_private.has_admission())) WITH CHECK((SELECT owl_app_gate_private.has_admission()));

CREATE OR REPLACE FUNCTION owl_trash_private.lock_entry(p_room uuid, p_entry uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare state jsonb;
begin
 if owl_app_gate_private.has_admission() is distinct from true then return null; end if;
 if p_entry is null or p_room is null then return null; end if;
 perform 1 from public.wishlist_members m where m.room_id=p_room and m.user_id=auth.uid() for key share;
 if not found then return null; end if;
 perform pg_advisory_xact_lock(hashtextextended('ourwishlist-trash/'||p_room::text||'/'||p_entry::text,0));
 if owl_app_gate_private.has_admission() is distinct from true then return null; end if;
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
 where (select owl_app_gate_private.has_admission()) and a.room_id=p_room and a.snapshot is not null and exists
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
 select * from owl_trash_private.read_page(p_room,p_before,p_before_id)
 where (select owl_app_gate_private.has_admission());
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
  if owl_app_gate_private.has_admission() is distinct from true then
    raise exception using errcode='42501',message='Subscription admission required';
  end if;
  if current_user_id is null then
    raise exception 'Сначала войдите в приложение';
  end if;

  loop
    new_code := upper(substr(encode(extensions.gen_random_bytes(8), 'hex'), 1, 10));
    exit when not exists (
      select 1 from public.wishlist_rooms r where r.invite_code = new_code
    );
  end loop;

  if owl_app_gate_private.has_admission() is distinct from true then
    raise exception using errcode='42501',message='Subscription admission required';
  end if;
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
  if owl_app_gate_private.has_admission() is distinct from true then
    raise exception using errcode='42501',message='Subscription admission required';
  end if;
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

  if owl_app_gate_private.has_admission() is distinct from true then
    raise exception using errcode='42501',message='Subscription admission required';
  end if;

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
  if owl_app_gate_private.has_admission() is distinct from true then
    raise exception using errcode='42501',message='Subscription admission required';
  end if;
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
 if owl_app_gate_private.has_admission() is distinct from true then return 'unavailable'; end if;
 state:=owl_trash_private.lock_entry(p_room,p_entry);
 if owl_app_gate_private.has_admission() is distinct from true then return 'unavailable'; end if;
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
 select case when owl_app_gate_private.has_admission() then exists (select 1 from public.wishlist_members m where m.room_id=p_room and m.user_id=auth.uid()) else false end;
$function$;

CREATE OR REPLACE FUNCTION public.wish_discussion_page(p_room uuid, p_item uuid, p_before timestamp with time zone DEFAULT NULL::timestamp with time zone, p_before_id uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  select case when owl_app_gate_private.has_admission() then owl_discussion_private.page(p_room,p_item,p_before,p_before_id) else null::jsonb end;
$function$;

CREATE OR REPLACE FUNCTION public.remove_wish_comment(p_room uuid, p_item uuid, p_thread uuid, p_comment uuid, p_expected_revision integer)
 RETURNS text
 LANGUAGE sql
 SET search_path TO ''
AS $function$
  select case when owl_app_gate_private.has_admission() then owl_discussion_private.mutate(p_room,p_item,p_thread,'remove',p_comment,null,p_expected_revision) else 'unavailable'::text end;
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
   where (select owl_app_gate_private.has_admission()) and d.user_id=(select auth.uid()) and (p_before is null)=(p_before_id is null)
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
  if owl_app_gate_private.has_admission() is distinct from true then return 'unavailable'; end if;
  select d.telegram_id into actor from public.wishlist_members m
    join public.wishlist_device_identities d on d.user_id=m.user_id
    where m.room_id=p_room and m.user_id=(select auth.uid()) for share of m,d;
  if not found then return 'unavailable'; end if;
  perform 1 from public.wishlist_items w where w.room_id=p_room and w.id=p_item for update;
  if not found then return 'unavailable'; end if;
  if owl_app_gate_private.has_admission() is distinct from true then return 'unavailable'; end if;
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
  if owl_app_gate_private.has_admission() is distinct from true then return null; end if;
  if owl_discussion_private.mutate(p_room,p_item,null,'open',null,null,null)='unavailable' then return null; end if;
  return owl_discussion_private.page(p_room,p_item,null,null);
end $function$;

CREATE OR REPLACE FUNCTION public.save_wish_comment(p_room uuid, p_item uuid, p_thread uuid, p_comment uuid, p_body text, p_expected_revision integer)
 RETURNS text
 LANGUAGE sql
 SET search_path TO ''
AS $function$
  select case when owl_app_gate_private.has_admission() then owl_discussion_private.mutate(p_room,p_item,p_thread,'comment',p_comment,p_body,p_expected_revision) else 'unavailable'::text end;
$function$;

CREATE OR REPLACE FUNCTION public.set_wish_reaction(p_room uuid, p_item uuid, p_thread uuid, p_reaction text)
 RETURNS text
 LANGUAGE sql
 SET search_path TO ''
AS $function$
  select case when owl_app_gate_private.has_admission() then owl_discussion_private.mutate(p_room,p_item,p_thread,'reaction',null,p_reaction,null) else 'unavailable'::text end;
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
 if owl_app_gate_private.has_admission() is distinct from true then return 'unavailable'; end if;
 if p_item is null then return 'unavailable'; end if;
 state:=owl_trash_private.lock_entry(p_room,p_entry);
 if owl_app_gate_private.has_admission() is distinct from true then return 'unavailable'; end if;
 if state is null then return 'unavailable'; end if;
 if state ? 'item' then
  if state->>'item'<>p_item::text then return 'conflict'; end if;
  return case when state->'snapshot'='null'::jsonb then 'restored' else 'moved' end;
 end if;
 select to_jsonb(w) into current_row from public.wishlist_items w
 where w.room_id=p_room and w.id=p_item for update;
 if not found then return 'unavailable'; end if;
 if owl_app_gate_private.has_admission() is distinct from true then return 'unavailable'; end if;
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
  if owl_app_gate_private.has_admission() is distinct from true then
    raise exception using errcode='42501',message='Subscription admission required';
  end if;
 update owl_trash_private.entries a set snapshot=null where a.room_id=new.room_id and a.item_id=new.id
 and a.entry_id=current_setting('ourwishlist.trash_restore',true)::uuid and ((jsonb_build_object('completed_at',null) || a.snapshot)-'content_revision')=(to_jsonb(new)-'content_revision');
 if not found then raise exception 'Stored wish changed; restoration not applied'; end if;
 return null;
end $function$;

-- Existing Stage create/join accidentally have direct anon+service grants; only actual client
-- Auth role requires these. Owner remains owner. All other function ACLs are unchanged.
REVOKE ALL ON FUNCTION public.create_wishlist_room(),public.join_wishlist_room(text) FROM PUBLIC,anon,service_role;
GRANT EXECUTE ON FUNCTION public.create_wishlist_room(),public.join_wishlist_room(text) TO authenticated;

-- One statement snapshot, invoker rights; no service key or profile fields and no data on deny.
-- Return array even for an admitted empty room. Explicit final gate check protects against TTL/race
-- during statement; already-returned data and in-flight request caveats still apply.
CREATE FUNCTION public.owl_app_gate_snapshot(p_room_id uuid) RETURNS jsonb
LANGUAGE sql VOLATILE SECURITY INVOKER SET search_path=''
AS $snapshot$
 with admitted as materialized (
    select r.id from public.wishlist_rooms r
     where r.id=p_room_id and (select owl_app_gate_private.has_admission())
       and exists(select 1 from public.wishlist_members m where m.room_id=r.id and m.user_id=auth.uid())
 ), captured as materialized (
    select a.id, coalesce((select jsonb_agg(to_jsonb(w) order by w.created_at,w.id)
      from (select w1.id,w1.room_id,w1.text,w1.done,w1.url,w1.created_at,w1.description,w1.priority,
           w1.category_id,w1.planned_for,w1.estimated_price_kopecks,w1.completed_at,w1.content_revision
      from public.wishlist_items w1 where w1.room_id=a.id order by w1.created_at,w1.id limit 501) w),'[]'::jsonb) as items
    from admitted a
 )
 select coalesce((select case when owl_app_gate_private.has_admission() then
    case when jsonb_array_length(c.items)>500 then jsonb_build_object('status','unavailable') else
      jsonb_build_object('status','allowed','roomId',c.id,'items',c.items) end
   else jsonb_build_object('status','denied') end from captured c),jsonb_build_object('status','denied'));
$snapshot$;
REVOKE ALL ON FUNCTION public.owl_app_gate_snapshot(uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.owl_app_gate_snapshot(uuid) TO authenticated;
NOTIFY pgrst,'reload schema';
COMMIT;

