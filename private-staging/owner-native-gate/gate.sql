-- REVIEW CANDIDATE ONLY. Separate Staging native-session gate; no panel or messaging RPC.
-- Do not apply to a hosted database without fresh review and explicit Staging approval.
-- Requires the exact proof-only schema already applied to the isolated project.
begin;
do $guard$
begin
 if current_database()<>'postgres' or current_user<>'postgres'
 or not exists(select from pg_catalog.pg_roles where rolname=current_user and not rolsuper and rolbypassrls)
 or (select count(*) from pg_catalog.pg_roles where rolname in('anon','authenticated','authenticator','service_role'))<>4
 or exists(select from pg_catalog.pg_roles where rolname in('anon','authenticated','authenticator','service_role') and pg_catalog.pg_has_role(oid,'postgres','MEMBER'))
 or not exists(select from auth.custom_oauth_providers where identifier='custom:telegram-owner' and enabled and issuer='https://oauth.telegram.org'
 and pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(id::text,'UTF8')),'hex')='e90dde0b555f08f38988600aefe0d1d299862a685f8c2e675731220f490d2ba1')
 or pg_catalog.to_regnamespace('owl_owner_enrollment_proof') is null
 or pg_catalog.to_regclass('owl_owner_enrollment_proof.selection') is null
 or pg_catalog.to_regclass('owl_owner_enrollment_proof.attempt') is null
 or pg_catalog.to_regprocedure('owl_owner_enrollment_proof.current_selection(uuid,uuid)') is null
 or pg_catalog.to_regprocedure('owl_owner_enrollment_proof.native_digest(uuid,uuid)') is null
 or pg_catalog.to_regclass('auth.sessions') is null
 or not pg_catalog.has_table_privilege('postgres','auth.sessions','SELECT')
 or not pg_catalog.has_any_column_privilege('postgres','auth.sessions','UPDATE')
 or exists(select from pg_catalog.pg_proc p where p.pronamespace='public'::pg_catalog.regnamespace and p.proname like 'owner\_native\_gate\_%' escape '\')
 then raise exception 'isolated native gate prerequisites denied';end if;
 -- Revalidate the native identity FK used by the prior proof lock order.
 if not exists(select from pg_catalog.pg_constraint c
 join pg_catalog.pg_attribute ca on ca.attrelid=c.conrelid and ca.attname='user_id'
 join pg_catalog.pg_attribute pa on pa.attrelid=c.confrelid and pa.attname='id'
 where c.contype='f' and c.conrelid='auth.identities'::pg_catalog.regclass and c.confrelid='auth.users'::pg_catalog.regclass
 and c.convalidated and not c.condeferrable and not c.condeferred and c.conkey=array[ca.attnum] and c.confkey=array[pa.attnum]
 and (select count(*)=4 and bool_and(t.tgenabled in('O','A')) from pg_catalog.pg_trigger t where t.tgconstraint=c.oid and t.tgisinternal))
 then raise exception 'native identity lock prerequisite mismatch';end if;
 -- Reuse, don't alter or weaken, the verified private proof boundary.
 if exists(select from pg_catalog.pg_namespace n,lateral pg_catalog.aclexplode(coalesce(n.nspacl,pg_catalog.acldefault('n',n.nspowner))) x
 where n.nspname='owl_owner_enrollment_proof' and (n.nspowner<>'postgres'::pg_catalog.regrole or x.grantee<>n.nspowner))
 or exists(select from pg_catalog.pg_class c,lateral pg_catalog.aclexplode(coalesce(c.relacl,pg_catalog.acldefault('r',c.relowner))) x
 where c.relnamespace='owl_owner_enrollment_proof'::pg_catalog.regnamespace and c.relkind='r' and (c.relowner<>'postgres'::pg_catalog.regrole or not c.relrowsecurity or x.grantee<>c.relowner))
 or exists(select from pg_catalog.pg_proc p,lateral pg_catalog.aclexplode(coalesce(p.proacl,pg_catalog.acldefault('f',p.proowner))) x
 where p.pronamespace='owl_owner_enrollment_proof'::pg_catalog.regnamespace and (p.proowner<>'postgres'::pg_catalog.regrole or x.grantee<>p.proowner))
 then raise exception 'proof boundary mismatch';end if;
end $guard$;
create schema owl_owner_native_gate;
revoke all on schema owl_owner_native_gate from public,anon,authenticated,authenticator,service_role;
create table owl_owner_native_gate.binding (
 singleton boolean primary key default true check(singleton),
 generation uuid not null, uid uuid not null, identity_id uuid not null,
 session_id uuid not null, session_created_at timestamptz not null,
 actor uuid not null check(actor<>uid and actor<>identity_id and actor<>session_id and actor<>generation and actor::text ~ '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'),
 subject_digest text collate "C" not null check(subject_digest ~ '^[0-9a-f]{64}$'),
 audience text collate "C" not null check(audience ~ '^[1-9][0-9]{0,15}$' and audience::numeric<=9007199254740991),
 prepared_at bigint not null, pending_until bigint not null check(pending_until>prepared_at and pending_until<=prepared_at+600),
 observed_at bigint, observed_token_exp bigint, proof_hash text collate "C" check(proof_hash is null or proof_hash ~ '^[0-9a-f]{64}$'),
 activated_at bigint, active_until bigint, revoked_at bigint,
 state text not null check(state in('prepared','observed','active','revoked')),
 check(observed_at is null or (observed_at>=prepared_at and observed_at<pending_until and observed_token_exp>observed_at)),
 check(activated_at is null or (observed_at is not null and activated_at>=observed_at and activated_at<pending_until and proof_hash is not null and active_until>activated_at and active_until<=activated_at+600 and active_until<=pending_until)),
 check((state='prepared' and observed_at is null and observed_token_exp is null and activated_at is null and proof_hash is null and revoked_at is null)
   or (state='observed' and observed_at is not null and observed_token_exp is not null and activated_at is null and proof_hash is null and revoked_at is null)
   or (state='active' and observed_at is not null and activated_at is not null and active_until is not null and proof_hash is not null and revoked_at is null)
   or (state='revoked' and revoked_at is not null))
);
alter table owl_owner_native_gate.binding enable row level security;
revoke all on all tables in schema owl_owner_native_gate from public,anon,authenticated,authenticator,service_role;

create function owl_owner_native_gate.provider_ok(p_aud text) returns boolean language sql volatile set search_path='' as $$
 select coalesce(p_aud collate pg_catalog."C" ~ '^[1-9][0-9]{0,15}$',false) and
 coalesce((select count(*)=1 and bool_and(enabled and issuer='https://oauth.telegram.org' and client_id=p_aud and
 pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(id::text,'UTF8')),'hex')='e90dde0b555f08f38988600aefe0d1d299862a685f8c2e675731220f490d2ba1')
 from auth.custom_oauth_providers where identifier='custom:telegram-owner'),false);
$$;
-- Lock the exact native session; do not write Auth or use an account's newest session as a fallback.
create function owl_owner_native_gate.session_created(p_uid uuid,p_session_id uuid) returns timestamptz
 language plpgsql volatile set search_path='' set row_security=off set lock_timeout='2s' as $$
declare born timestamptz;ends timestamptz;
begin
 select s.created_at,s.not_after into born,ends from auth.sessions s where s.id=p_session_id and s.user_id=p_uid for share;
 if not found or born is null or born>pg_catalog.clock_timestamp() or (ends is not null and ends<=pg_catalog.clock_timestamp()) then return null;end if;
 return born;
end $$;
create function owl_owner_native_gate.token_time_ok(p_iat bigint,p_exp bigint) returns boolean language sql volatile set search_path='' as $$
 select coalesce(p_iat>=owl_owner_enrollment_proof.clock_s()-600 and p_iat<=owl_owner_enrollment_proof.clock_s()+5
 and p_exp>owl_owner_enrollment_proof.clock_s() and p_exp>p_iat and p_exp<=p_iat+3600,false);
$$;
-- Explicit operator-only intent, before any new proof. Actor is an independent random UUID supplied by operator.
create function owl_owner_native_gate.operator_prepare(p_uid uuid,p_identity_id uuid,p_session_id uuid,p_actor uuid)
 returns boolean language plpgsql volatile set search_path='' set row_security=off set lock_timeout='2s' as $$
declare s owl_owner_enrollment_proof.selection; n bigint; born timestamptz;
begin
 if pg_catalog.current_setting('transaction_isolation')<>'read committed' or p_actor is null or p_session_id is null or p_uid is null or p_identity_id is null then return false;end if;
 lock table owl_owner_native_gate.binding in share row exclusive mode;
 if exists(select from owl_owner_native_gate.binding where state<>'revoked') then return false;end if;
 s:=owl_owner_enrollment_proof.current_selection(p_uid,p_identity_id);
 if s.generation is null or not owl_owner_native_gate.provider_ok(s.audience) or p_actor in(p_uid,p_identity_id,p_session_id,s.generation)
 or p_actor::text !~ '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
 or exists(select from owl_owner_enrollment_proof.attempt a where a.generation=s.generation) then return false;end if;
 born:=owl_owner_native_gate.session_created(p_uid,p_session_id); n:=owl_owner_enrollment_proof.clock_s();
 if born is null or born<pg_catalog.clock_timestamp()-interval '10 minutes' or s.expires_at<=n or not owl_owner_native_gate.provider_ok(s.audience) then return false;end if;
 -- Revoked binding may be replaced only by explicit operator preparation against a fresh generation.
 if exists(select from owl_owner_native_gate.binding b where b.generation=s.generation) then return false;end if;
 insert into owl_owner_native_gate.binding(singleton,generation,uid,identity_id,session_id,session_created_at,actor,subject_digest,audience,prepared_at,pending_until,state)
 values(true,s.generation,s.uid,s.identity_id,p_session_id,born,p_actor,s.subject_digest,s.audience,n,s.expires_at,'prepared')
 on conflict(singleton) do update set generation=excluded.generation,uid=excluded.uid,identity_id=excluded.identity_id,session_id=excluded.session_id,
 session_created_at=excluded.session_created_at,actor=excluded.actor,subject_digest=excluded.subject_digest,audience=excluded.audience,
 prepared_at=excluded.prepared_at,pending_until=excluded.pending_until,observed_at=null,observed_token_exp=null,proof_hash=null,
 activated_at=null,active_until=null,revoked_at=null,state='prepared';
 return true;
end $$;
-- Private state check; callers hold binding table lock. Revalidate exact native identity and session each time.
create function owl_owner_native_gate.exact_native(b owl_owner_native_gate.binding,p_uid uuid,p_identity_id uuid,p_session_id uuid,p_actor uuid,p_digest text,p_aud text)
 returns boolean language plpgsql volatile set search_path='' set row_security=off set lock_timeout='2s' as $$
begin
 if b.generation is null or p_uid is distinct from b.uid or p_identity_id is distinct from b.identity_id or p_session_id is distinct from b.session_id
 or p_actor is distinct from b.actor or p_digest collate pg_catalog."C" is distinct from b.subject_digest or p_aud collate pg_catalog."C" is distinct from b.audience
 or pg_catalog.current_setting('transaction_isolation')<>'read committed' or not owl_owner_native_gate.provider_ok(b.audience) then return false;end if;
 return owl_owner_enrollment_proof.native_digest(b.uid,b.identity_id) is not distinct from b.subject_digest
 and owl_owner_native_gate.session_created(b.uid,b.session_id) is not distinct from b.session_created_at
 and owl_owner_native_gate.provider_ok(b.audience);
end $$;
-- A trusted BFF may record evidence of the exact native session; this is NOT authorization.
create function public.owner_native_gate_observe(p_uid uuid,p_identity_id uuid,p_session_id uuid,p_actor uuid,p_digest text,p_aud text,p_iat bigint,p_exp bigint)
 returns boolean language plpgsql volatile security definer set search_path='' set row_security=off set lock_timeout='2s' as $$
declare b owl_owner_native_gate.binding;s owl_owner_enrollment_proof.selection;n bigint;
begin
 if pg_catalog.current_setting('transaction_isolation')<>'read committed' or not owl_owner_native_gate.token_time_ok(p_iat,p_exp) then return false;end if;
 lock table owl_owner_native_gate.binding in share row exclusive mode;
 select * into b from owl_owner_native_gate.binding where singleton and state='prepared';
 if not found or p_uid is distinct from b.uid or p_identity_id is distinct from b.identity_id then return false;end if;
 s:=owl_owner_enrollment_proof.current_selection(p_uid,p_identity_id);
 if s.generation is distinct from b.generation or s.subject_digest is distinct from b.subject_digest or s.audience is distinct from b.audience
 or exists(select from owl_owner_enrollment_proof.attempt a where a.generation=b.generation)
 or not owl_owner_native_gate.exact_native(b,p_uid,p_identity_id,p_session_id,p_actor,p_digest,p_aud) then return false;end if;
 n:=owl_owner_enrollment_proof.clock_s();
 if n>=b.pending_until or not owl_owner_native_gate.token_time_ok(p_iat,p_exp) then return false;end if;
 update owl_owner_native_gate.binding set state='observed',observed_at=n,observed_token_exp=p_exp where singleton;
 return true;
end $$;
-- Separate, explicit operator activation after a NEW confirmed proof. Neither observe nor confirm alone grants access.
create function owl_owner_native_gate.operator_activate(p_uid uuid,p_identity_id uuid,p_session_id uuid,p_actor uuid,p_proof_hash text)
 returns boolean language plpgsql volatile set search_path='' set row_security=off set lock_timeout='2s' as $$
declare b owl_owner_native_gate.binding;s owl_owner_enrollment_proof.selection;a owl_owner_enrollment_proof.attempt;n bigint;
begin
 if pg_catalog.current_setting('transaction_isolation')<>'read committed' or not owl_owner_enrollment_proof.hex_ok(p_proof_hash) then return false;end if;
 lock table owl_owner_native_gate.binding in share row exclusive mode;
 select * into b from owl_owner_native_gate.binding where singleton and state='observed';
 if not found or p_uid is distinct from b.uid or p_identity_id is distinct from b.identity_id then return false;end if;
 s:=owl_owner_enrollment_proof.current_selection(p_uid,p_identity_id);
 if s.generation is distinct from b.generation or s.subject_digest is distinct from b.subject_digest or s.audience is distinct from b.audience
 or not owl_owner_native_gate.exact_native(b,p_uid,p_identity_id,p_session_id,p_actor,b.subject_digest,b.audience) then return false;end if;
 select * into a from owl_owner_enrollment_proof.attempt where attempt_hash=p_proof_hash and generation=b.generation and state='confirmed' for update;
 n:=owl_owner_enrollment_proof.clock_s();
 if not found or a.nonce is not null or a.issued_at<b.observed_at or a.confirmed_at<b.observed_at or a.confirmed_at>n
 or a.result_expires_at<=n or a.challenge_expires_at<=n or b.pending_until<=n or b.observed_token_exp<=n then return false;end if;
 update owl_owner_native_gate.binding set state='active',proof_hash=p_proof_hash,activated_at=n,active_until=least(n+600,b.pending_until) where singleton;
 return true;
end $$;
-- Private operator kill switch. No deletion of drafts, users or identities.
create function owl_owner_native_gate.operator_revoke() returns boolean language plpgsql volatile
 set search_path='' set row_security=off set lock_timeout='2s' as $$
begin
 if pg_catalog.current_setting('transaction_isolation')<>'read committed' then return false;end if;
 lock table owl_owner_native_gate.binding in share row exclusive mode;
 update owl_owner_native_gate.binding set state='revoked',revoked_at=owl_owner_enrollment_proof.clock_s() where singleton and state<>'revoked';
 return found;
end $$;
-- Diagnostic only; future draft actions need their own atomic check+mutation transaction, not a cached probe.
create function public.owner_native_gate_probe(p_uid uuid,p_identity_id uuid,p_session_id uuid,p_actor uuid,p_digest text,p_aud text,p_iat bigint,p_exp bigint)
 returns boolean language plpgsql volatile security definer set search_path='' set row_security=off set lock_timeout='2s' as $$
declare b owl_owner_native_gate.binding;s owl_owner_enrollment_proof.selection;
begin
 if pg_catalog.current_setting('transaction_isolation')<>'read committed' or not owl_owner_native_gate.token_time_ok(p_iat,p_exp) then return false;end if;
 lock table owl_owner_native_gate.binding in share row exclusive mode;
 select * into b from owl_owner_native_gate.binding where singleton and state='active';
 if not found or b.active_until<=owl_owner_enrollment_proof.clock_s() or p_uid is distinct from b.uid or p_identity_id is distinct from b.identity_id then return false;end if;
 -- A replaced, expired or purged proof selection also closes the short-lived gate.
 s:=owl_owner_enrollment_proof.current_selection(p_uid,p_identity_id);
 if s.generation is distinct from b.generation or s.subject_digest is distinct from b.subject_digest or s.audience is distinct from b.audience then return false;end if;
 return owl_owner_native_gate.exact_native(b,p_uid,p_identity_id,p_session_id,p_actor,p_digest,p_aud)
 and owl_owner_native_gate.token_time_ok(p_iat,p_exp) and b.active_until>owl_owner_enrollment_proof.clock_s() and s.expires_at>owl_owner_enrollment_proof.clock_s();
end $$;
revoke all on all functions in schema owl_owner_native_gate from public,anon,authenticated,authenticator,service_role;
revoke all on function public.owner_native_gate_observe(uuid,uuid,uuid,uuid,text,text,bigint,bigint),public.owner_native_gate_probe(uuid,uuid,uuid,uuid,text,text,bigint,bigint) from public,anon,authenticated,authenticator,service_role;
grant execute on function public.owner_native_gate_observe(uuid,uuid,uuid,uuid,text,text,bigint,bigint),public.owner_native_gate_probe(uuid,uuid,uuid,uuid,text,text,bigint,bigint) to service_role;
do $verify$
declare n oid:='owl_owner_native_gate'::pg_catalog.regnamespace;r text;f record;srv oid:='service_role'::pg_catalog.regrole;
begin
 if exists(select from pg_catalog.pg_namespace ns,lateral pg_catalog.aclexplode(coalesce(ns.nspacl,pg_catalog.acldefault('n',ns.nspowner))) x where ns.oid=n and x.grantee<>ns.nspowner)
 or exists(select from pg_catalog.pg_class c,lateral pg_catalog.aclexplode(coalesce(c.relacl,pg_catalog.acldefault('r',c.relowner))) x where c.relnamespace=n and c.relkind='r' and x.grantee<>c.relowner)
 or exists(select from pg_catalog.pg_class c where c.relnamespace=n and c.relkind='r' and not c.relrowsecurity)
 or exists(select from pg_catalog.pg_proc p,lateral pg_catalog.aclexplode(coalesce(p.proacl,pg_catalog.acldefault('f',p.proowner))) x where p.pronamespace=n and x.grantee<>p.proowner)
 or (select count(*) from pg_catalog.pg_proc where pronamespace='public'::pg_catalog.regnamespace and proname like 'owner\_native\_gate\_%' escape '\')<>2
 or exists(select from owl_owner_native_gate.binding) then raise exception 'native gate ACL or initial state mismatch';end if;
 for f in select p.* from pg_catalog.pg_proc p where p.pronamespace='public'::pg_catalog.regnamespace and p.proname in ('owner_native_gate_observe','owner_native_gate_probe') loop
  if not f.prosecdef or f.proowner<>'postgres'::pg_catalog.regrole or not pg_catalog.has_function_privilege(srv,f.oid,'EXECUTE')
  or exists(select from pg_catalog.aclexplode(coalesce(f.proacl,pg_catalog.acldefault('f',f.proowner))) x where x.grantee not in(f.proowner,srv) or (x.grantee=srv and x.is_grantable)) then raise exception 'native gate service ACL mismatch';end if;
  foreach r in array array['anon','authenticated','authenticator'] loop
   if pg_catalog.has_function_privilege(r,f.oid,'EXECUTE') then raise exception 'browser native gate access';end if;
  end loop;
 end loop;
end $verify$;
commit;
