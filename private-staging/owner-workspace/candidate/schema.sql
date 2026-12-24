-- Candidate, NOT an app migration. Run only on an isolated local database for this proof.
begin;
do $$begin
  if current_setting('owl.owner_stage_target',true) is distinct from 'isolated-owner-candidate' then raise exception 'stage guard disabled';end if;
  if to_regclass('public.wishlist_device_identities') is null then raise exception 'application identity binding required';end if;
end$$;
create schema owl_owner_stage;
revoke all on schema owl_owner_stage from public,anon,authenticated;
grant usage on schema owl_owner_stage to service_role;
create table owl_owner_stage.enrollment(actor bigint primary key check(actor>0), singleton boolean not null default true unique check(singleton));
create table owl_owner_stage.revision(actor bigint not null,draft_id uuid not null,version int not null check(version>0),rid uuid not null,
 title text not null check(length(title) between 1 and 80),body text not null check(length(body) between 1 and 3200),url text check(url in('https://tomik312.github.io/our-wishlist/','https://t.me/OurWishlist812Bot')),
 stamp timestamptz not null default clock_timestamp(), primary key(actor,draft_id,version), unique(actor,rid));
create index stage_owner_latest on owl_owner_stage.revision(actor,stamp desc,draft_id,version desc);
-- Zero deliverable recipients in this *staging-only* design. No chat or consent data is imported.
-- The real subscribed audience is unknown, not zero. Return null to the review UI.
create table owl_owner_stage.ticket(id uuid primary key default gen_random_uuid(),actor bigint not null, uid uuid not null,draft_id uuid not null, version int not null,
 expires timestamptz not null,confirmed_at timestamptz,state text not null check(state in('pending','cancelled','confirmed')), check ((state='confirmed')=(confirmed_at is not null)), foreign key(actor,draft_id,version) references owl_owner_stage.revision(actor,draft_id,version));
alter table owl_owner_stage.enrollment enable row level security;alter table owl_owner_stage.revision enable row level security;alter table owl_owner_stage.ticket enable row level security;
revoke all on all tables in schema owl_owner_stage from public,anon,authenticated,service_role;
grant select on owl_owner_stage.enrollment to service_role;
grant select,insert on owl_owner_stage.revision to service_role;
grant select,insert,update(state,confirmed_at),delete on owl_owner_stage.ticket to service_role;
create function public.owner_panel_stage_call(p_uid uuid,p_actor bigint,p jsonb) returns jsonb language plpgsql volatile security invoker set search_path='' as $$
declare a text:=p->>'action'; b jsonb; rec owl_owner_stage.revision; tok owl_owner_stage.ticket; did uuid; ver int; plain text;
  bad constant jsonb:='{"status":400}';conflict constant jsonb:='{"status":409}';deny constant jsonb:='{"status":403}';
begin
  if p_uid is null or p_actor is null or not exists(select 1 from public.wishlist_device_identities where user_id=p_uid and telegram_id=p_actor)
     or not exists(select 1 from owl_owner_stage.enrollment where actor=p_actor) then return deny;end if;
  if a not in('draft.access','draft.save','draft.resume','draft.preview','editor.test.prepare','editor.test.confirm','editor.test.cancel','simulation.history') or a is null then return bad;end if;
  -- Serialize owner operations (quota is bounded to one enrolled staging actor).
  perform pg_advisory_xact_lock(p_actor);
  if a='draft.access' then b:='{"editor":"draft-only"}';
  elsif a='draft.save' then
    if not (p ? 'requestId' and p ? 'draft' and jsonb_typeof(p->'draft')='object' and (p->'draft') ?& array['title','text','url']) then return bad;end if;
    select * into rec from owl_owner_stage.revision where actor=p_actor and rid=(p->>'requestId')::uuid;
    if found then
      if rec.title is distinct from (p#>>'{draft,title}') or rec.body is distinct from (p#>>'{draft,text}')
         or rec.url is distinct from (p#>>'{draft,url}')
         or (rec.version=1 and (p ? 'draftId' or p ? 'expectedVersion'))
         or (rec.version>1 and (rec.draft_id is distinct from (p->>'draftId')::uuid or rec.version-1 is distinct from (p->>'expectedVersion')::int))
      then return conflict;end if; b:=jsonb_build_object('draftId',rec.draft_id,'version',rec.version);
    else
      if (select count(*) from owl_owner_stage.revision where actor=p_actor)>=128 then return '{"status":429}';end if;
      if p ? 'draftId' then
       did:=(p->>'draftId')::uuid;select max(version) into ver from owl_owner_stage.revision where actor=p_actor and draft_id=did;
       if ver is null or ver is distinct from (p->>'expectedVersion')::int then return conflict;end if;ver:=ver+1;
      else did:=gen_random_uuid();ver:=1;end if;
      insert into owl_owner_stage.revision(actor,draft_id,version,rid,title,body,url) values(p_actor,did,ver,(p->>'requestId')::uuid,p#>>'{draft,title}',p#>>'{draft,text}',p#>>'{draft,url}');
      b:=jsonb_build_object('draftId',did,'version',ver);
    end if;
  elsif a='draft.resume' then
    select * into rec from owl_owner_stage.revision where actor=p_actor order by stamp desc,draft_id,version desc limit 1;
    b:=jsonb_build_object('draft',case when found then jsonb_build_object('draftId',rec.draft_id,'version',rec.version,'title',rec.title,'text',rec.body,'url',rec.url) else null end);
  elsif a='simulation.history' then
    -- No bulk campaign API, transport or worker in candidate. Self rehearsal is NOT a campaign.
    -- Last ten receipts for this bound owner/device, not recipient or campaign data.
    select jsonb_build_object('items','[]'::jsonb,'next',null,'delivery','simulation-only',
      'rehearsals',coalesce(jsonb_agg(jsonb_build_object('version',r.version,'confirmedAt',
        floor(extract(epoch from r.confirmed_at)*1000)::bigint) order by r.confirmed_at desc,r.id),'[]'::jsonb))
      into b from (select id,version,confirmed_at from owl_owner_stage.ticket
        where actor=p_actor and uid=p_uid and state='confirmed' and confirmed_at>clock_timestamp()-interval '15 min'
        order by confirmed_at desc,id limit 10) r;
  elsif a='editor.test.cancel' then
    update owl_owner_stage.ticket set state='cancelled' where id=(p->>'previewId')::uuid and actor=p_actor and uid=p_uid and state='pending' and expires>clock_timestamp();
    if not found then return conflict;end if;b:='{"cancelled":true}';
  else
    select * into rec from owl_owner_stage.revision where actor=p_actor and draft_id=(p->>'draftId')::uuid order by version desc limit 1;
    if not found or rec.version is distinct from (p->>'version')::int then return conflict;end if;
    plain:=concat_ws(E'\n\n',rec.title,rec.body,rec.url,'Отписаться от новостей: /stop_news');
    b:=jsonb_build_object('draftId',rec.draft_id,'version',rec.version,'plainText',plain);
    if a='draft.preview' then b:=b||'{"delivery":"disabled"}';
    elsif a='editor.test.prepare' then
      -- One active ticket per device, fifteen minute retention for retry receipts, hard quota across devices.
      delete from owl_owner_stage.ticket where actor=p_actor and (expires < clock_timestamp()-interval '15 min' or (uid=p_uid and state<>'confirmed'));
      if (select count(*) from owl_owner_stage.ticket where actor=p_actor)>=64 then return '{"status":429}';end if;
      insert into owl_owner_stage.ticket(actor,uid,draft_id,version,expires,state) values(p_actor,p_uid,rec.draft_id,rec.version,clock_timestamp()+interval '3 min','pending') returning * into tok;
      b:=b||jsonb_build_object('previewId',tok.id,'optedInCount',null,'audienceSource','unconfigured','scope','owner-only','delivery','simulation-only');
    elsif a='editor.test.confirm' then
      if (p->>'intent') is distinct from 'mock-to-self-only' then return bad;end if;
      select * into tok from owl_owner_stage.ticket where id=(p->>'previewId')::uuid and actor=p_actor and uid=p_uid and draft_id=rec.draft_id and version=rec.version;
      if not found or tok.state='cancelled' or (tok.state='pending' and tok.expires<=clock_timestamp()) then return conflict;end if;
      if tok.state='pending' then update owl_owner_stage.ticket set state='confirmed',confirmed_at=clock_timestamp() where id=tok.id;end if;
      b:=jsonb_build_object('version',tok.version,'scope','owner-only','delivery','simulation-only');
    end if;
  end if;
  return jsonb_build_object('status',200,'data',b);
exception when invalid_text_representation or check_violation or not_null_violation or numeric_value_out_of_range then return bad;end;
$$;
revoke all on function public.owner_panel_stage_call(uuid,bigint,jsonb) from public,anon,authenticated;
grant execute on function public.owner_panel_stage_call(uuid,bigint,jsonb) to service_role;
commit;
