-- Only deterministic fictitious identities in the runner's newly created database.
insert into auth.users(id) values ('00000000-0000-4000-8000-000000000001'),
 ('00000000-0000-4000-8000-000000000002'),('00000000-0000-4000-8000-000000000003');
insert into public.wishlist_device_identities(user_id,telegram_id)
 select id, row_number() over(order by id) from auth.users;
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-4000-8000-000000000001';
select room_id, invite_code from public.create_wishlist_room() \gset
insert into public.wishlist_items(id,room_id,text,description,priority)
 values ('00000000-0000-4000-8000-000000000099', :'room_id', 'Synthetic native fixture', 'No user data', 3);
set request.jwt.claim.sub = '00000000-0000-4000-8000-000000000002';
select public.join_wishlist_room(:'invite_code') = :'room_id'::uuid as partner_joined \gset
\if :partner_joined
update public.wishlist_items set done=true,estimated_price_kopecks=125099,category_id='culture',planned_for=DATE '2028-02-29' where id='00000000-0000-4000-8000-000000000099';
\else
\quit 1
\endif

-- Persist a second, explicitly archived wish across the cold logical restore.
insert into public.wishlist_items
 (id,room_id,text,description,priority,done,url,category_id,planned_for,estimated_price_kopecks,created_at)
 values ('00000000-0000-4000-8000-000000000098',:'room_id','Synthetic archived fixture','Saved note',3,true,
  'https://example.test/fixture','culture',DATE '2028-02-29',0,'2026-01-02T03:04:05.123456Z');
select public.move_wish_to_trash(:'room_id',w.id,'00000000-0000-4000-8000-000000000097',
 to_jsonb(w)-array['id','room_id','created_at'])='moved' as archived
 from public.wishlist_items w where w.id='00000000-0000-4000-8000-000000000098' \gset
\if :archived
\else
\quit 1
\endif
