-- Isolated Stage ONLY. Review exact target connector project before apply.
-- Never use on production. No existing data/roles/diagnostic schemas modified.
BEGIN;
DO $stage_guard$
BEGIN
 IF current_database() <> 'postgres'
 OR to_regnamespace('owl_app_gate_private') IS NOT NULL
 OR to_regprocedure('auth.uid()') IS NULL OR to_regprocedure('auth.jwt()') IS NULL
 OR to_regclass('owl_owner_native_gate.binding') IS NULL
 OR to_regclass('owl_owner_enrollment_proof.selection') IS NULL
 OR to_regclass('owl_stage_member_private.pilot') IS NULL
 OR to_regclass('owl_stage_member_private.slots') IS NULL
 THEN RAISE EXCEPTION 'OurWishlist isolated Stage fingerprint mismatch (sjdypwutolbovmjkmcas)'; END IF;
 IF (SELECT count(*) FROM auth.users) <> 1
 OR EXISTS(SELECT 1 FROM auth.users WHERE is_anonymous)
 OR EXISTS(SELECT 1 FROM public.wishlist_rooms)
 OR EXISTS(SELECT 1 FROM public.wishlist_members)
 OR EXISTS(SELECT 1 FROM public.wishlist_items)
 OR EXISTS(SELECT 1 FROM public.wishlist_device_identities)
 OR EXISTS(SELECT 1 FROM public.wishlist_profiles)
 OR EXISTS(SELECT 1 FROM owl_owner_native_gate.binding)
 OR (SELECT count(*) FROM owl_owner_enrollment_proof.selection) <> 1
 OR (SELECT count(*) FROM owl_owner_enrollment_proof.selection s JOIN auth.users u ON u.id=s.uid
     WHERE s.singleton AND s.subject_digest ~ '^[0-9a-f]{64}$' AND s.audience ~ '^[0-9]+$') <> 1
 OR (SELECT count(*) FROM owl_stage_member_private.pilot) <> 1
 OR NOT EXISTS(SELECT 1 FROM owl_stage_member_private.pilot WHERE singleton AND channel=-1002290321735)
 OR (SELECT array_agg(slot ORDER BY slot) FROM owl_stage_member_private.slots)
       IS DISTINCT FROM ARRAY['subscribed','unsubscribed']::text[]
 THEN RAISE EXCEPTION 'OurWishlist isolated Stage baseline changed (sjdypwutolbovmjkmcas)'; END IF;
END $stage_guard$;

CREATE SCHEMA owl_app_gate_private;
REVOKE ALL ON SCHEMA owl_app_gate_private FROM PUBLIC,anon,authenticated,service_role;

CREATE TABLE owl_app_gate_private.policy (
 singleton boolean PRIMARY KEY CHECK(singleton),
 stage_ref text NOT NULL CHECK(stage_ref='sjdypwutolbovmjkmcas'),
 mode text NOT NULL CHECK(mode IN ('locked','required')),
 channel_id bigint CHECK(channel_id=-1002290321735),
 generation bigint NOT NULL CHECK(generation BETWEEN 1 AND 9007199254740991),
 freshness_ms integer NOT NULL CHECK(freshness_ms BETWEEN 1 AND 300000),
 CHECK((mode='locked' AND channel_id IS NULL) OR (mode='required' AND channel_id IS NOT NULL))
);
INSERT INTO owl_app_gate_private.policy VALUES(true,'sjdypwutolbovmjkmcas','locked',NULL,1,300000);

CREATE FUNCTION owl_app_gate_private.policy_generation_guard() RETURNS trigger LANGUAGE plpgsql
 SET search_path=pg_catalog,pg_temp AS $$
BEGIN
 IF NEW.generation <= OLD.generation OR NEW.stage_ref <> OLD.stage_ref OR NOT NEW.singleton THEN
  RAISE EXCEPTION 'policy generation must advance'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER policy_generation_guard BEFORE UPDATE ON owl_app_gate_private.policy
 FOR EACH ROW EXECUTE FUNCTION owl_app_gate_private.policy_generation_guard();

CREATE TABLE owl_app_gate_private.actors (
 actor_key uuid PRIMARY KEY DEFAULT pg_catalog.gen_random_uuid(),
 telegram_id bigint UNIQUE NOT NULL CHECK(telegram_id BETWEEN 1 AND 9007199254740991)
);
-- Receipts deliberately have no ON DELETE CASCADE to auth.users or sessions.
-- Replays remain fenced through the entire signed launch validity interval.
CREATE TABLE owl_app_gate_private.receipts (
 digest text PRIMARY KEY CHECK(digest ~ '^[0-9a-f]{64}$'),
 uid uuid NOT NULL,
 session_id uuid NOT NULL,
 session_created_at timestamptz NOT NULL,
 telegram_id bigint NOT NULL CHECK(telegram_id BETWEEN 1 AND 9007199254740991),
 auth_date bigint NOT NULL CHECK(auth_date BETWEEN 1 AND 9007199254740991),
 retain_until_ms bigint NOT NULL CHECK(retain_until_ms > 0)
);
CREATE TABLE owl_app_gate_private.uid_identity (
 uid uuid PRIMARY KEY,
 actor_key uuid NOT NULL REFERENCES owl_app_gate_private.actors(actor_key)
);
CREATE TABLE owl_app_gate_private.bindings (
 session_id uuid PRIMARY KEY,
 uid uuid NOT NULL REFERENCES owl_app_gate_private.uid_identity(uid),
 session_created_at timestamptz NOT NULL,
 actor_key uuid NOT NULL REFERENCES owl_app_gate_private.actors(actor_key),
 version bigint NOT NULL DEFAULT 1 CHECK(version BETWEEN 1 AND 9007199254740991),
 receipt_digest text NOT NULL REFERENCES owl_app_gate_private.receipts(digest),
 auth_date bigint NOT NULL,
 proof_expires_at_ms bigint NOT NULL,
 revoked boolean NOT NULL DEFAULT false
);
CREATE INDEX bindings_actor_idx ON owl_app_gate_private.bindings(actor_key);
CREATE INDEX receipts_retain_idx ON owl_app_gate_private.receipts(retain_until_ms);

-- One definitive lease and one one-shot reservation per account/channel/generation.
CREATE TABLE owl_app_gate_private.actor_state (
 actor_key uuid NOT NULL REFERENCES owl_app_gate_private.actors(actor_key),
 channel_id bigint NOT NULL CHECK(channel_id=-1002290321735),
 generation bigint NOT NULL CHECK(generation BETWEEN 1 AND 9007199254740991),
 decision text NOT NULL DEFAULT 'unavailable' CHECK(decision IN ('member','not_member','unavailable')),
 lease_from_ms bigint,
 lease_until_ms bigint,
 ticket_id uuid,
 ticket_sid uuid,
 ticket_version bigint,
 started_at_ms bigint,
 deadline_at_ms bigint,
 last_started_at_ms bigint CHECK(last_started_at_ms>0),
 PRIMARY KEY(actor_key,channel_id,generation),
 CHECK((decision='member' AND lease_from_ms IS NOT NULL AND lease_until_ms IS NOT NULL
   AND lease_until_ms>lease_from_ms AND lease_until_ms-lease_from_ms<=300000)
   OR (decision <> 'member' AND lease_from_ms IS NULL AND lease_until_ms IS NULL)),
 CHECK((ticket_id IS NULL AND ticket_sid IS NULL AND ticket_version IS NULL AND started_at_ms IS NULL AND deadline_at_ms IS NULL)
   OR (ticket_id IS NOT NULL AND ticket_sid IS NOT NULL AND ticket_version IS NOT NULL
       AND started_at_ms IS NOT NULL AND deadline_at_ms IS NOT NULL
       AND deadline_at_ms>started_at_ms AND deadline_at_ms-started_at_ms<=5000))
);
ALTER TABLE owl_app_gate_private.policy ENABLE ROW LEVEL SECURITY;
ALTER TABLE owl_app_gate_private.actors ENABLE ROW LEVEL SECURITY;
ALTER TABLE owl_app_gate_private.receipts ENABLE ROW LEVEL SECURITY;
ALTER TABLE owl_app_gate_private.uid_identity ENABLE ROW LEVEL SECURITY;
ALTER TABLE owl_app_gate_private.bindings ENABLE ROW LEVEL SECURITY;
ALTER TABLE owl_app_gate_private.actor_state ENABLE ROW LEVEL SECURITY;

CREATE FUNCTION owl_app_gate_private.clock_ms() RETURNS bigint LANGUAGE sql VOLATILE
 SET search_path=pg_catalog,pg_temp AS $$
 SELECT floor(extract(epoch FROM clock_timestamp())*1000)::bigint;
$$;
-- Read-only current active Auth session. No use of user-editable metadata.
CREATE FUNCTION owl_app_gate_private.live_session(p_uid uuid,p_sid uuid,p_now bigint)
RETURNS timestamptz LANGUAGE sql STABLE SET search_path=pg_catalog,pg_temp AS $$
 SELECT s.created_at FROM auth.sessions s JOIN auth.users u ON u.id=s.user_id
 WHERE s.id=p_sid AND s.user_id=p_uid AND s.created_at IS NOT NULL
 AND u.is_anonymous IS TRUE AND u.role='authenticated' AND u.deleted_at IS NULL
 AND (u.banned_until IS NULL OR u.banned_until<=to_timestamp(p_now/1000.0))
 AND (s.not_after IS NULL OR s.not_after>to_timestamp(p_now/1000.0));
$$;
-- Writers serialize against session deletion/replacement; no network while locked.
CREATE FUNCTION owl_app_gate_private.lock_live_session(p_uid uuid,p_sid uuid,p_now bigint)
RETURNS timestamptz LANGUAGE sql VOLATILE SET search_path=pg_catalog,pg_temp AS $$
 SELECT s.created_at FROM auth.sessions s JOIN auth.users u ON u.id=s.user_id
 WHERE s.id=p_sid AND s.user_id=p_uid AND s.created_at IS NOT NULL
 AND u.is_anonymous IS TRUE AND u.role='authenticated' AND u.deleted_at IS NULL
 AND (u.banned_until IS NULL OR u.banned_until<=to_timestamp(p_now/1000.0))
 AND (s.not_after IS NULL OR s.not_after>to_timestamp(p_now/1000.0))
 FOR UPDATE OF s;
$$;
CREATE FUNCTION owl_app_gate_private.binding_valid(p_sid uuid,p_actor uuid,p_version bigint,p_now bigint)
RETURNS boolean LANGUAGE sql STABLE SET search_path=pg_catalog,pg_temp AS $$
 SELECT EXISTS(
  SELECT 1 FROM owl_app_gate_private.bindings b
  JOIN owl_app_gate_private.uid_identity m ON m.uid=b.uid AND m.actor_key=b.actor_key
  JOIN owl_app_gate_private.actors a ON a.actor_key=b.actor_key
  JOIN owl_app_gate_private.receipts r ON r.digest=b.receipt_digest AND r.uid=b.uid AND r.session_id=b.session_id
    AND r.session_created_at=b.session_created_at AND r.telegram_id=a.telegram_id AND r.auth_date=b.auth_date
  WHERE b.session_id=p_sid AND b.actor_key=p_actor AND b.version=p_version AND NOT b.revoked AND b.proof_expires_at_ms>p_now
   AND owl_app_gate_private.live_session(b.uid,b.session_id,p_now)=b.session_created_at
   AND NOT EXISTS (SELECT 1 FROM public.wishlist_device_identities d WHERE d.user_id=b.uid AND d.telegram_id IS DISTINCT FROM a.telegram_id)
 );
$$;

-- Server-only bind: input is exclusively the trusted SDK/HMAC verified tuple.
CREATE FUNCTION public.owl_app_gate_bind(p_uid uuid,p_session_id uuid,p_telegram_id bigint,p_receipt_digest text,p_auth_date bigint)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path=pg_catalog,pg_temp SET lock_timeout='1500ms' AS $$
DECLARE stamp bigint; live timestamptz; b owl_app_gate_private.bindings%ROWTYPE;
 r owl_app_gate_private.receipts%ROWTYPE; actor uuid; mapped uuid; v bigint; found_binding boolean;
BEGIN
 PERFORM 1 FROM owl_app_gate_private.policy WHERE singleton AND mode='required' AND channel_id=-1002290321735 FOR SHARE;
 IF NOT FOUND OR p_uid IS NULL OR p_session_id IS NULL OR p_telegram_id IS NULL OR p_telegram_id NOT BETWEEN 1 AND 9007199254740991
   OR p_receipt_digest IS NULL OR p_receipt_digest !~ '^[0-9a-f]{64}$' OR p_auth_date IS NULL OR p_auth_date<1 THEN RETURN NULL; END IF;
 stamp:=owl_app_gate_private.clock_ms();
 live:=owl_app_gate_private.lock_live_session(p_uid,p_session_id,stamp);
 IF live IS NULL THEN RETURN NULL; END IF;
 stamp:=owl_app_gate_private.clock_ms();
 IF owl_app_gate_private.live_session(p_uid,p_session_id,stamp) IS DISTINCT FROM live THEN RETURN NULL; END IF;
 -- Avoid bigint overflow before multiplying. Existing exact receipts may be reused for 24h.
 IF p_auth_date>stamp/1000+30 OR p_auth_date<=stamp/1000-86400 THEN RETURN NULL; END IF;
 SELECT * INTO b FROM owl_app_gate_private.bindings WHERE session_id=p_session_id FOR UPDATE;
 found_binding:=FOUND;
 IF found_binding AND (b.uid<>p_uid OR b.session_created_at<>live OR b.revoked) THEN RETURN NULL; END IF;
 IF EXISTS (SELECT 1 FROM public.wishlist_device_identities d WHERE d.user_id=p_uid AND d.telegram_id IS DISTINCT FROM p_telegram_id)
 OR EXISTS (SELECT 1 FROM owl_app_gate_private.uid_identity m JOIN owl_app_gate_private.actors a USING(actor_key)
            WHERE m.uid=p_uid AND a.telegram_id<>p_telegram_id)
 OR (found_binding AND NOT EXISTS (SELECT 1 FROM owl_app_gate_private.actors a WHERE a.actor_key=b.actor_key AND a.telegram_id=p_telegram_id))
 THEN
  UPDATE owl_app_gate_private.bindings SET revoked=true,version=version+1
    WHERE session_id=p_session_id AND uid=p_uid AND NOT revoked;
  RETURN NULL;
 END IF;
 -- Finite isolated two-account pilot: serialize only creation of actors.
 -- Reject a third account before storing its receipt or identity metadata.
 LOCK TABLE owl_app_gate_private.actors IN SHARE ROW EXCLUSIVE MODE;
 IF NOT EXISTS(SELECT 1 FROM owl_app_gate_private.actors WHERE telegram_id=p_telegram_id)
  AND (SELECT count(*) FROM owl_app_gate_private.actors)>=2 THEN RETURN NULL; END IF;
 SELECT * INTO r FROM owl_app_gate_private.receipts WHERE digest=p_receipt_digest;
 IF NOT FOUND THEN
  IF p_auth_date<stamp/1000-300 THEN RETURN NULL; END IF;
  INSERT INTO owl_app_gate_private.receipts(digest,uid,session_id,session_created_at,telegram_id,auth_date,retain_until_ms)
   VALUES(p_receipt_digest,p_uid,p_session_id,live,p_telegram_id,p_auth_date,(p_auth_date+86430)*1000)
   ON CONFLICT(digest) DO NOTHING;
  SELECT * INTO r FROM owl_app_gate_private.receipts WHERE digest=p_receipt_digest;
 END IF;
 IF NOT FOUND OR r.uid<>p_uid OR r.session_id<>p_session_id OR r.session_created_at<>live OR r.telegram_id<>p_telegram_id OR r.auth_date<>p_auth_date
 OR (NOT found_binding AND p_auth_date<stamp/1000-300) THEN RETURN NULL; END IF;
 INSERT INTO owl_app_gate_private.actors(telegram_id) VALUES(p_telegram_id) ON CONFLICT(telegram_id) DO NOTHING;
 SELECT actor_key INTO actor FROM owl_app_gate_private.actors WHERE telegram_id=p_telegram_id FOR UPDATE;
 IF actor IS NULL THEN RETURN NULL; END IF;
 INSERT INTO owl_app_gate_private.uid_identity(uid,actor_key) VALUES(p_uid,actor) ON CONFLICT(uid) DO NOTHING;
 SELECT actor_key INTO mapped FROM owl_app_gate_private.uid_identity WHERE uid=p_uid;
 IF mapped IS DISTINCT FROM actor THEN RETURN NULL; END IF;
 IF NOT found_binding THEN
  INSERT INTO owl_app_gate_private.bindings(session_id,uid,session_created_at,actor_key,receipt_digest,auth_date,proof_expires_at_ms)
   VALUES(p_session_id,p_uid,live,actor,p_receipt_digest,p_auth_date,(p_auth_date+86400)*1000)
   RETURNING version INTO v;
 ELSIF p_auth_date>b.auth_date THEN
  UPDATE owl_app_gate_private.bindings SET receipt_digest=p_receipt_digest,auth_date=p_auth_date,proof_expires_at_ms=(p_auth_date+86400)*1000,version=version+1
   WHERE session_id=p_session_id RETURNING version INTO v;
 ELSE
  v:=b.version; -- same signed receipt, or older valid receipt from this exact binding; no version downgrade.
 END IF;
 IF NOT owl_app_gate_private.binding_valid(p_session_id,actor,v,owl_app_gate_private.clock_ms()) THEN RETURN NULL; END IF;
 RETURN jsonb_build_object('sessionId',p_session_id,'actorKey',actor,'bindingVersion',v,'telegramId',p_telegram_id);
END $$;

-- Internal writer lock order: policy -> actual Auth session -> binding -> actor (account-wide).
CREATE FUNCTION owl_app_gate_private.lock_scope(p_sid uuid,p_actor uuid,p_version bigint,p_channel bigint,p_generation bigint,p_freshness integer)
RETURNS boolean LANGUAGE plpgsql VOLATILE SET search_path=pg_catalog,pg_temp AS $$
DECLARE uid0 uuid; live timestamptz; bound_created timestamptz;
BEGIN
 PERFORM 1 FROM owl_app_gate_private.policy WHERE singleton AND mode='required' AND channel_id=p_channel
  AND generation=p_generation AND freshness_ms=p_freshness AND channel_id=-1002290321735 FOR SHARE;
 IF NOT FOUND THEN RETURN false; END IF;
 SELECT uid INTO uid0 FROM owl_app_gate_private.bindings WHERE session_id=p_sid;
 IF uid0 IS NULL THEN RETURN false; END IF;
 live:=owl_app_gate_private.lock_live_session(uid0,p_sid,owl_app_gate_private.clock_ms());
 IF live IS NULL THEN RETURN false; END IF;
 SELECT session_created_at INTO bound_created FROM owl_app_gate_private.bindings WHERE session_id=p_sid AND uid=uid0
  AND actor_key=p_actor AND version=p_version AND NOT revoked FOR UPDATE;
 IF NOT FOUND OR bound_created IS DISTINCT FROM live THEN RETURN false; END IF;
 PERFORM 1 FROM owl_app_gate_private.actors WHERE actor_key=p_actor FOR UPDATE;
 IF NOT FOUND THEN RETURN false; END IF;
 RETURN owl_app_gate_private.binding_valid(p_sid,p_actor,p_version,owl_app_gate_private.clock_ms());
END $$;

CREATE FUNCTION public.owl_app_gate_reserve(p_session_id uuid,p_actor_key uuid,p_binding_version bigint,p_channel_id bigint,p_generation bigint,p_freshness_ms integer,p_timeout_ms integer)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path=pg_catalog,pg_temp SET lock_timeout='1500ms' AS $$
DECLARE stamp bigint; ticket uuid; deadline bigint;
BEGIN
 IF p_timeout_ms IS NULL OR p_timeout_ms NOT BETWEEN 1 AND 5000
 OR NOT owl_app_gate_private.lock_scope(p_session_id,p_actor_key,p_binding_version,p_channel_id,p_generation,p_freshness_ms)
 THEN RETURN NULL; END IF;
 stamp:=owl_app_gate_private.clock_ms(); deadline:=stamp+p_timeout_ms;
 INSERT INTO owl_app_gate_private.actor_state(actor_key,channel_id,generation)
  VALUES(p_actor_key,p_channel_id,p_generation) ON CONFLICT DO NOTHING;
 UPDATE owl_app_gate_private.actor_state SET ticket_id=gen_random_uuid(),ticket_sid=p_session_id,ticket_version=p_binding_version,
  started_at_ms=stamp,deadline_at_ms=deadline,last_started_at_ms=stamp
 WHERE actor_key=p_actor_key AND channel_id=p_channel_id AND generation=p_generation AND (ticket_id IS NULL OR deadline_at_ms<=stamp)
 AND (last_started_at_ms IS NULL OR last_started_at_ms<=stamp-2000)
 RETURNING ticket_id INTO ticket;
 IF ticket IS NULL THEN RETURN NULL; END IF;
 RETURN jsonb_build_object('id',ticket,'startedAtMs',stamp,'deadlineAtMs',deadline);
END $$;

CREATE FUNCTION public.owl_app_gate_finish(p_session_id uuid,p_actor_key uuid,p_binding_version bigint,p_channel_id bigint,p_generation bigint,p_freshness_ms integer,
 p_ticket_id uuid,p_started_at_ms bigint,p_deadline_at_ms bigint,p_outcome text,p_upstream_expiry_ms bigint DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path=pg_catalog,pg_temp SET lock_timeout='1500ms' AS $$
DECLARE stamp bigint; r owl_app_gate_private.actor_state%ROWTYPE; expiry bigint; next_decision text; origin_uid uuid; actor_tg bigint;
 denied constant jsonb:=jsonb_build_object('applied',false,'leaseUntilMs',NULL);
BEGIN
 IF p_outcome IS NULL OR p_outcome NOT IN ('member','not_member','unavailable') OR
  (p_outcome<>'member' AND p_upstream_expiry_ms IS NOT NULL)
 OR NOT owl_app_gate_private.lock_scope(p_session_id,p_actor_key,p_binding_version,p_channel_id,p_generation,p_freshness_ms)
 THEN RETURN denied; END IF;
 SELECT * INTO r FROM owl_app_gate_private.actor_state
 WHERE actor_key=p_actor_key AND channel_id=p_channel_id AND generation=p_generation
 AND ticket_id=p_ticket_id AND ticket_sid=p_session_id AND ticket_version=p_binding_version
 AND started_at_ms=p_started_at_ms AND deadline_at_ms=p_deadline_at_ms FOR UPDATE;
 IF NOT FOUND THEN RETURN denied; END IF;
 stamp:=owl_app_gate_private.clock_ms();
 IF stamp<r.started_at_ms OR stamp>=r.deadline_at_ms OR NOT owl_app_gate_private.binding_valid(p_session_id,p_actor_key,p_binding_version,stamp)
 THEN RETURN denied; END IF;
 IF p_outcome='not_member' THEN
  next_decision:='not_member'; expiry:=NULL;
 ELSIF p_outcome='member' AND (p_upstream_expiry_ms IS NULL OR p_upstream_expiry_ms BETWEEN stamp+1 AND 9007199254740991) THEN
  expiry:=least(r.started_at_ms+p_freshness_ms,coalesce(p_upstream_expiry_ms,9007199254740991)); 
  IF expiry>stamp THEN next_decision:='member'; ELSE next_decision:='unavailable'; END IF;
 ELSE
  next_decision:='unavailable';
 END IF;
 IF next_decision='member' THEN
  -- Subtransaction: if immutable legacy origin mapping conflicts or the ticket
  -- expires during this step, roll back every map insertion and grant together.
  BEGIN
   SELECT b.uid,a.telegram_id INTO origin_uid,actor_tg FROM owl_app_gate_private.bindings b
   JOIN owl_app_gate_private.actors a USING(actor_key) WHERE b.session_id=p_session_id AND b.actor_key=p_actor_key;
   IF origin_uid IS NULL OR actor_tg IS NULL THEN RAISE no_data_found; END IF;
   INSERT INTO public.wishlist_device_identities(user_id,telegram_id) VALUES(origin_uid,actor_tg)
    ON CONFLICT(user_id) DO NOTHING;
   PERFORM 1 FROM public.wishlist_device_identities WHERE user_id=origin_uid AND telegram_id=actor_tg FOR SHARE;
   IF NOT FOUND THEN RAISE no_data_found; END IF;
   -- Account-wide lease may admit every independently verified, current bound
   -- session of this actor only after this positive observation. Always insert,
   -- never reassign/update any legacy identity. Inactive/mismatched bindings excluded.
   INSERT INTO public.wishlist_device_identities(user_id,telegram_id)
    SELECT DISTINCT b.uid,actor_tg FROM owl_app_gate_private.bindings b
    WHERE b.actor_key=p_actor_key AND b.uid<>origin_uid
      AND owl_app_gate_private.binding_valid(b.session_id,b.actor_key,b.version,owl_app_gate_private.clock_ms())
    ON CONFLICT(user_id) DO NOTHING;
   stamp:=owl_app_gate_private.clock_ms();
   IF stamp>=r.deadline_at_ms OR stamp>=expiry
    OR NOT owl_app_gate_private.binding_valid(p_session_id,p_actor_key,p_binding_version,stamp) THEN
     RAISE no_data_found;
   END IF;
   UPDATE owl_app_gate_private.actor_state SET decision='member',lease_from_ms=r.started_at_ms,lease_until_ms=expiry,
    ticket_id=NULL,ticket_sid=NULL,ticket_version=NULL,started_at_ms=NULL,deadline_at_ms=NULL
    WHERE actor_key=p_actor_key AND channel_id=p_channel_id AND generation=p_generation;
  EXCEPTION WHEN no_data_found THEN RETURN denied;
  END;
 ELSIF next_decision='not_member' THEN
  UPDATE owl_app_gate_private.actor_state SET decision='not_member',lease_from_ms=NULL,lease_until_ms=NULL,
   ticket_id=NULL,ticket_sid=NULL,ticket_version=NULL,started_at_ms=NULL,deadline_at_ms=NULL
   WHERE actor_key=p_actor_key AND channel_id=p_channel_id AND generation=p_generation;
 ELSE
  -- Transient/invalid result never extends or creates a lease. Retain the exact previous decision/expiry.
  UPDATE owl_app_gate_private.actor_state SET ticket_id=NULL,ticket_sid=NULL,ticket_version=NULL,started_at_ms=NULL,deadline_at_ms=NULL
   WHERE actor_key=p_actor_key AND channel_id=p_channel_id AND generation=p_generation;
  expiry:=CASE WHEN r.decision='member' AND r.lease_from_ms<=stamp AND r.lease_until_ms>stamp THEN r.lease_until_ms ELSE NULL END;
 END IF;
 RETURN jsonb_build_object('applied',true,'leaseUntilMs',expiry);
END $$;

CREATE FUNCTION public.owl_app_gate_status(p_uid uuid,p_session_id uuid,p_channel_id bigint,p_generation bigint,p_freshness_ms integer)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE stamp bigint; pol owl_app_gate_private.policy%ROWTYPE; b owl_app_gate_private.bindings%ROWTYPE; r owl_app_gate_private.actor_state%ROWTYPE;
 unavailable constant jsonb:=jsonb_build_object('status','unavailable');
BEGIN
 stamp:=owl_app_gate_private.clock_ms();
 IF owl_app_gate_private.live_session(p_uid,p_session_id,stamp) IS NULL THEN RETURN unavailable; END IF;
 SELECT * INTO pol FROM owl_app_gate_private.policy WHERE singleton;
 IF NOT FOUND THEN RETURN unavailable; END IF;
 -- Isolated Stage lockdown is not production baseline/off or authorization.
 IF pol.mode='locked' THEN RETURN unavailable; END IF;
 IF pol.mode<>'required' OR pol.channel_id<>-1002290321735 OR pol.channel_id IS DISTINCT FROM p_channel_id
 OR pol.generation IS DISTINCT FROM p_generation OR pol.freshness_ms IS DISTINCT FROM p_freshness_ms THEN RETURN unavailable; END IF;
 SELECT * INTO b FROM owl_app_gate_private.bindings WHERE session_id=p_session_id AND uid=p_uid;
 IF NOT FOUND OR NOT owl_app_gate_private.binding_valid(p_session_id,b.actor_key,b.version,stamp) THEN RETURN unavailable; END IF;
 SELECT * INTO r FROM owl_app_gate_private.actor_state WHERE actor_key=b.actor_key AND channel_id=pol.channel_id AND generation=pol.generation;
 IF NOT FOUND THEN RETURN unavailable; END IF;
 IF r.decision='member' AND r.lease_from_ms<=stamp AND r.lease_until_ms>stamp AND r.lease_until_ms-r.lease_from_ms<=pol.freshness_ms
 AND EXISTS(SELECT 1 FROM public.wishlist_device_identities d JOIN owl_app_gate_private.actors a ON a.telegram_id=d.telegram_id
            WHERE d.user_id=b.uid AND a.actor_key=b.actor_key) THEN
  RETURN jsonb_build_object('status','member','expiresAtMs',r.lease_until_ms);
 END IF;
 IF r.decision='not_member' THEN RETURN jsonb_build_object('status','not_member'); END IF;
 RETURN unavailable;
END $$;

-- This no-argument predicate is the only private authorization surface for RLS/RPC.
-- It reads the gateway-authenticated JWT (not user_metadata) and actual Auth row.
-- No SELECT FOR UPDATE, writes, lazy binding, or network, so read-only REST GET works.
CREATE FUNCTION owl_app_gate_private.has_admission()
RETURNS boolean LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE claims jsonb; uid0 uuid; sid0 uuid; stamp bigint;
BEGIN
 claims:=auth.jwt(); uid0:=auth.uid(); stamp:=owl_app_gate_private.clock_ms();
 IF uid0 IS NULL OR claims IS NULL OR claims->>'sub' IS DISTINCT FROM uid0::text
 OR claims->>'iss' IS DISTINCT FROM 'https://sjdypwutolbovmjkmcas.supabase.co/auth/v1'
 OR claims->'aud' IS DISTINCT FROM '"authenticated"'::jsonb OR claims->'role' IS DISTINCT FROM '"authenticated"'::jsonb
 OR claims->'is_anonymous' IS DISTINCT FROM 'true'::jsonb
 OR coalesce(claims->>'session_id','') !~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
 OR jsonb_typeof(claims->'exp') IS DISTINCT FROM 'number' OR NOT ((claims->>'exp')::numeric>stamp/1000.0)
 THEN RETURN false; END IF;
 sid0:=(claims->>'session_id')::uuid;
 RETURN EXISTS(
  SELECT 1 FROM owl_app_gate_private.bindings b CROSS JOIN owl_app_gate_private.policy p
  JOIN owl_app_gate_private.actor_state a ON a.actor_key=b.actor_key AND a.channel_id=p.channel_id AND a.generation=p.generation
  WHERE b.session_id=sid0 AND b.uid=uid0 AND p.singleton AND p.mode='required' AND p.channel_id=-1002290321735
   AND a.decision='member' AND a.lease_from_ms<=stamp AND a.lease_until_ms>stamp AND a.lease_until_ms-a.lease_from_ms<=p.freshness_ms
   AND owl_app_gate_private.binding_valid(sid0,b.actor_key,b.version,stamp)
   AND EXISTS(SELECT 1 FROM public.wishlist_device_identities d JOIN owl_app_gate_private.actors m ON m.telegram_id=d.telegram_id
              WHERE d.user_id=b.uid AND m.actor_key=b.actor_key)
 );
EXCEPTION WHEN invalid_text_representation OR numeric_value_out_of_range THEN RETURN false;
END $$;

REVOKE ALL ON ALL TABLES IN SCHEMA owl_app_gate_private FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA owl_app_gate_private FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION public.owl_app_gate_bind(uuid,uuid,bigint,text,bigint),
 public.owl_app_gate_reserve(uuid,uuid,bigint,bigint,bigint,integer,integer),
 public.owl_app_gate_finish(uuid,uuid,bigint,bigint,bigint,integer,uuid,bigint,bigint,text,bigint),
 public.owl_app_gate_status(uuid,uuid,bigint,bigint,integer) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.owl_app_gate_bind(uuid,uuid,bigint,text,bigint),
 public.owl_app_gate_reserve(uuid,uuid,bigint,bigint,bigint,integer,integer),
 public.owl_app_gate_finish(uuid,uuid,bigint,bigint,bigint,integer,uuid,bigint,bigint,text,bigint),
 public.owl_app_gate_status(uuid,uuid,bigint,bigint,integer) TO service_role;
GRANT USAGE ON SCHEMA owl_app_gate_private TO authenticated;
GRANT EXECUTE ON FUNCTION owl_app_gate_private.has_admission() TO authenticated;
COMMIT;
