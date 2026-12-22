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
