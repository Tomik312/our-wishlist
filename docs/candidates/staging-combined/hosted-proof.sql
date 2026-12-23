-- ONLY authorized OurWishlist Staging (project id sjdypwutolbovmjkmcas).
-- Rollback-only SQL-role exercise. Synthetic negative account IDs, not Telegram targets.
-- No app/backend requests, contacts, notifications, emails, permanent rows or schema changes.
begin;
set local lock_timeout='2s';
set local statement_timeout='30s';
set local plpgsql.check_asserts=on;
lock table public.wishlist_rooms,public.wishlist_members,public.wishlist_items,
 public.wishlist_device_identities,public.wishlist_profiles in share row exclusive mode;
do $$
declare
 a constant uuid:='6f776c36-6120-4b00-8000-000000000001';
 b constant uuid:='6f776c36-6120-4b00-8000-000000000002';
 x constant uuid:='6f776c36-6120-4b00-8000-000000000003';
 w constant uuid:='6f776c36-6120-4b00-8000-000000000010';
 e constant uuid:='6f776c36-6120-4b00-8000-000000000020';
 c constant uuid:='6f776c36-6120-4b00-8000-000000000030';
 room uuid; outsider_room uuid; invitation text; thread uuid; token uuid; revised uuid; restored_token uuid;
 payload jsonb; page jsonb; archive_expected jsonb; first_stamp timestamptz;
 lower_bound timestamptz; affected int; direct_denied boolean:=false; anonymous_denied boolean:=false;
begin
 -- Observed empty Staging only; production/occupied/partially migrated databases fail closed.
 assert not exists(select from public.wishlist_items) and not exists(select from public.wishlist_rooms)
    and not exists(select from public.wishlist_members) and not exists(select from public.wishlist_device_identities)
    and not exists(select from public.wishlist_profiles), 'synthetic exercise requires empty Staging';
 assert not exists(select from owl_trash_private.entries) and not exists(select from owl_discussion_private.threads)
    and not exists(select from owl_discussion_private.comments) and not exists(select from owl_discussion_private.reactions), 'private sidecars must be empty';
 assert not exists(select from auth.users where id in(a,b,x)), 'synthetic identity already occupied';
 -- Exactly the seven reviewed DML triggers, on the one expected relation. No extra hook on auth/users
 -- or any affected wishes, rooms, identity, or sidecar tables.
 assert (select count(*)=7 and bool_and(t.tgenabled='O' and ns.nspname='public' and rel.relname='wishlist_items'
   and (t.tgname||':'||pn.nspname||'.'||p.proname) in (
    'owl_explicit_trash_move:owl_trash_private.capture_move','owl_explicit_trash_restore:owl_trash_private.finish_restore',
    'owl_stamp_content_revision:owl_text_cas_private.stamp_content_revision','owl_record_completion:owl_memory_private.record_completion',
    'zz_discussion_archive:owl_discussion_private.bind_incarnation','zz_discussion_rekey:owl_discussion_private.bind_incarnation',
    'zz_discussion_restore:owl_discussion_private.bind_incarnation'))
  from pg_trigger t join pg_class rel on t.tgrelid=rel.oid join pg_namespace ns on rel.relnamespace=ns.oid
  join pg_proc p on t.tgfoid=p.oid join pg_namespace pn on p.pronamespace=pn.oid
  where not t.tgisinternal and ((ns.nspname='auth' and rel.relname='users') or
   (ns.nspname='public' and rel.relname in ('wishlist_rooms','wishlist_members','wishlist_items','wishlist_profiles','wishlist_device_identities'))
   or ns.nspname in ('owl_trash_private','owl_discussion_private'))), 'unexpected DML hooks, stop';
 insert into auth.users(id) values(a),(b),(x);
 insert into public.wishlist_device_identities(user_id,telegram_id) values(a,-620630000001),(b,-620630000002),(x,-620630000003);

 execute 'set local role authenticated';
 perform set_config('request.jwt.claim.sub',a::text,true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',a,'role','authenticated')::text,true);
 assert auth.uid()=a,'owner session unavailable';
 select room_id,invite_code into room,invitation from public.create_wishlist_room();
 assert room is not null and invitation is not null,'owner room';
 insert into public.wishlist_items(room_id,id,text,description,done) values(room,w,'SYNTHETIC_OWL_REHEARSAL','Synthetic only',false)
 returning content_revision,completed_at into token,first_stamp;
 assert token is not null and first_stamp is null,'initial completion/revision';
 payload:=public.open_wish_discussion(room,w);thread:=(payload->>'thread')::uuid;
 assert thread is not null and jsonb_array_length(payload->'comments')=0,'open discussion';
 assert public.save_wish_comment(room,w,thread,c,'Synthetic test',0)='saved','comment send';
 assert public.save_wish_comment(room,w,thread,c,'Synthetic test',0)='saved','idempotent retry';
 assert public.set_wish_reaction(room,w,thread,'heart')='saved','owner reaction';
 page:=public.wish_discussion_page(room,w);
 assert jsonb_array_length(page->'comments')=1 and (page#>>'{comments,0,mine}')::boolean,
  'one comment with own author flag';
 assert not (page#>'{comments,0}' ?| array['author_account','telegram_id','user_id']),'author privacy';

 perform set_config('request.jwt.claim.sub',b::text,true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',b,'role','authenticated')::text,true);
 assert auth.uid()=b,'partner session unavailable';
 assert public.join_wishlist_room(invitation)=room,'partner join';
 page:=public.wish_discussion_page(room,w);
 assert jsonb_array_length(page->'comments')=1 and not (page#>>'{comments,0,mine}')::boolean,'partner reads';
 assert public.save_wish_comment(room,w,thread,c,'Synthetic wrong author',1)='conflict','own-only edit';
 assert public.set_wish_reaction(room,w,thread,'heart')='saved','partner reaction';
 page:=public.wish_discussion_page(room,w);
 assert (page#>>'{reactions,0,total}')::int=2,'two independent reactions';
 assert public.set_wish_reaction(room,w,thread,null)='removed','reaction removal';
 assert public.set_wish_reaction(room,w,thread,null)='removed','idempotent reaction removal';
 lower_bound:=clock_timestamp();
 update public.wishlist_items set done=true,completed_at='2001-01-01' where id=w and room_id=room
 returning completed_at,content_revision into first_stamp,revised;
 assert first_stamp between lower_bound and clock_timestamp() and revised=token,'server completion timestamp, no spurious revision';
 update public.wishlist_items set text='SYNTHETIC_OWL_EDITED',description='Partner edit' where id=w and room_id=room and content_revision=token
 returning content_revision into revised;
 assert revised is not null and revised<>token,'CAS renews token';

 perform set_config('request.jwt.claim.sub',a::text,true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',a,'role','authenticated')::text,true);
 update public.wishlist_items set text='SYNTHETIC_OWL_STALE' where id=w and room_id=room and content_revision=token;
 get diagnostics affected=row_count;assert affected=0,'stale CAS rejected';
 select to_jsonb(v)-array['room_id','id','created_at','completed_at','content_revision'] into archive_expected
 from public.wishlist_items v where v.id=w and v.room_id=room;
 assert public.move_wish_to_trash(room,w,e,archive_expected||jsonb_build_object('content_revision',token))='conflict','stale archive token';
 assert public.move_wish_to_trash(room,w,e,archive_expected||jsonb_build_object('content_revision',revised))='moved','valid archive';
 assert public.move_wish_to_trash(room,w,e,archive_expected)='moved','safe repeated move';
 assert public.wish_discussion_page(room,w) is null,'archived comment invisible';

 perform set_config('request.jwt.claim.sub',b::text,true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',b,'role','authenticated')::text,true);
 assert public.restore_trashed_wish(room,e)='restored' and public.restore_trashed_wish(room,e)='restored','partner idempotent restore';
 select content_revision into restored_token from public.wishlist_items where id=w and room_id=room and completed_at=first_stamp;
 assert restored_token is not null and restored_token<>revised,'restore keeps exact completion stamp, renews CAS';
 update public.wishlist_items set description='Synthetic stale after restore' where id=w and room_id=room and content_revision=revised;
 get diagnostics affected=row_count;assert affected=0,'pre-restore CAS stale';
 page:=public.wish_discussion_page(room,w);
 assert (page->>'thread')::uuid=thread and jsonb_array_length(page->'comments')=1
  and (page#>>'{reactions,0,total}')::int=1,'restored original discussion and reaction, no duplicate';

 -- Check database permissions without exposing any content.
 begin
   perform 1 from owl_discussion_private.comments;
 exception when insufficient_privilege then direct_denied:=true;
 end;
 assert direct_denied,'raw private comments accessible';
 perform set_config('request.jwt.claim.sub',x::text,true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',x,'role','authenticated')::text,true);
 assert auth.uid()=x,'outsider session unavailable';
 select room_id into outsider_room from public.create_wishlist_room();
 assert outsider_room is not null and outsider_room<>room,'isolated different room';
 assert public.wish_discussion_page(room,w) is null and public.wish_discussion_page(outsider_room,w) is null
  and public.open_wish_discussion(room,w) is null,'outsider reads denied';
 assert public.save_wish_comment(room,w,thread,c,'Synthetic denied',0)='unavailable'
  and public.set_wish_reaction(room,w,thread,'heart')='unavailable'
  and public.restore_trashed_wish(room,e)='unavailable','outsider writes denied';
 update public.wishlist_items set description='Synthetic unauthorized' where id=w and room_id=room;
 get diagnostics affected=row_count;assert affected=0,'outsider CRUD denied';
 execute 'set local role anon';
 perform set_config('request.jwt.claim.sub','',true);
 perform set_config('request.jwt.claims','{"role":"anon"}',true);
 begin
  perform public.wish_discussion_page(room,w);
 exception when insufficient_privilege then anonymous_denied:=true;
 end;
 assert anonymous_denied,'anon RPC unexpectedly granted';
 execute 'reset role';
 -- No notice with identity, invite codes, content, or other private fields.
end $$;
rollback;
-- Connection must now be outside the transaction. Only aggregate harmless counters.
select true as assertions_completed,
 (select count(*) from public.wishlist_items) as wishes_remaining,
 (select count(*) from public.wishlist_rooms) as rooms_remaining,
 (select count(*) from public.wishlist_members) as members_remaining,
 (select count(*) from public.wishlist_device_identities) as identities_remaining,
 (select count(*) from public.wishlist_profiles) as profiles_remaining,
 (select count(*) from owl_trash_private.entries) as archive_remaining,
 (select count(*) from owl_discussion_private.threads) as threads_remaining,
 (select count(*) from owl_discussion_private.comments) as comments_remaining,
 (select count(*) from owl_discussion_private.reactions) as reactions_remaining,
 (select count(*) from auth.users where id in ('6f776c36-6120-4b00-8000-000000000001','6f776c36-6120-4b00-8000-000000000002','6f776c36-6120-4b00-8000-000000000003')) as synthetic_auth_remaining;
