-- Source only. No auth.users, app relations, network or real credentials. Not a migration.
BEGIN;
DO $guard$ BEGIN
 IF current_database() <> 'owl_channel_gate_local_lab' OR current_user <> 'owl_fixture_owner'
    OR current_setting('owl.channel_gate_lab', true) IS DISTINCT FROM 'local-synthetic-only' THEN
   RAISE EXCEPTION 'This file belongs only in the disposable local fixture harness';
 END IF;
END $guard$;
CREATE SCHEMA owl_stage_member_private AUTHORIZATION owl_fixture_owner;
REVOKE ALL ON SCHEMA owl_stage_member_private FROM PUBLIC, owl_fixture_service;
CREATE TABLE owl_stage_member_private.pilot (
 singleton boolean PRIMARY KEY CHECK(singleton),channel bigint CHECK(channel<0), expires timestamptz,
 CHECK((channel IS NULL) = (expires IS NULL))
);
INSERT INTO owl_stage_member_private.pilot VALUES(true,NULL,NULL);
CREATE TABLE owl_stage_member_private.slots (
 slot text PRIMARY KEY CHECK(slot IN ('subscribed','unsubscribed')),
 ticket uuid, binder_digest text, nonce_digest text, issued timestamptz, expires timestamptz,
 consumed boolean NOT NULL DEFAULT false, tag text UNIQUE,
 CHECK (num_nonnulls(ticket,binder_digest,nonce_digest,issued,expires) IN (0,5)),
 CHECK (NOT consumed OR ticket IS NOT NULL)
);
INSERT INTO owl_stage_member_private.slots(slot) VALUES ('subscribed'), ('unsubscribed');

-- Bounded, idempotent disposal. A scheduler/owner must call after the deadline if the
-- pilot goes completely idle. No extension/re-pinning; no stored sign-in credentials.
CREATE FUNCTION public.owl_stage_member_cleanup()
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE n integer; expiry timestamptz;
BEGIN
 SELECT expires INTO expiry FROM owl_stage_member_private.pilot WHERE singleton FOR UPDATE;
 IF expiry IS NULL OR clock_timestamp()<expiry THEN RETURN 0; END IF;
 UPDATE owl_stage_member_private.slots SET ticket=NULL,binder_digest=NULL,nonce_digest=NULL,issued=NULL,expires=NULL,consumed=false,tag=NULL
  WHERE ticket IS NOT NULL OR tag IS NOT NULL;
 GET DIAGNOSTICS n = ROW_COUNT;
 RETURN n;
END $$;
-- Trusted BFF only: allowed origin + owner approval + explicit consent + limiter BEFORE calling;
-- fix bot/channel in server configuration and independently check numeric channel from Telegram.
CREATE FUNCTION public.owl_stage_member_begin(p_slot text,p_channel bigint,p_gen bigint,
                                             p_binder_sha256 text,p_nonce_sha256 text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE t uuid; stamp timestamptz; cfg owl_stage_member_private.pilot%ROWTYPE;
BEGIN
 IF p_slot IS NULL OR p_slot NOT IN ('subscribed','unsubscribed') OR p_channel IS NULL OR p_channel>=0
    OR p_gen IS DISTINCT FROM 1 OR p_nonce_sha256 IS NULL OR p_binder_sha256 IS NULL
    OR p_nonce_sha256 !~ '^[0-9a-f]{64}$' OR p_binder_sha256 !~ '^[0-9a-f]{64}$' THEN RETURN NULL; END IF;
 SELECT * INTO STRICT cfg FROM owl_stage_member_private.pilot WHERE singleton FOR UPDATE;
 stamp := clock_timestamp();
 IF cfg.channel IS NULL THEN
  UPDATE owl_stage_member_private.pilot SET channel=p_channel, expires=stamp+interval '1 hour' WHERE singleton RETURNING * INTO cfg;
 END IF;
 IF cfg.expires<=stamp THEN PERFORM public.owl_stage_member_cleanup(); RETURN NULL; END IF;
 IF cfg.channel<>p_channel THEN RETURN NULL; END IF;
 UPDATE owl_stage_member_private.slots SET ticket=gen_random_uuid(),binder_digest=p_binder_sha256,
   nonce_digest=p_nonce_sha256,issued=stamp,expires=least(stamp+interval '180 seconds',cfg.expires),consumed=false
 WHERE slot=p_slot AND (ticket IS NULL OR expires<=stamp) RETURNING ticket INTO t;
 RETURN t;
END $$;

CREATE FUNCTION public.owl_stage_member_consume(p_slot text,p_channel bigint,p_gen bigint,p_ticket uuid,p_binder_sha256 text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE r owl_stage_member_private.slots%ROWTYPE; cfg owl_stage_member_private.pilot%ROWTYPE; stamp timestamptz;
BEGIN
 IF p_gen IS DISTINCT FROM 1 THEN RETURN NULL; END IF;
 SELECT * INTO cfg FROM owl_stage_member_private.pilot WHERE singleton AND channel=p_channel FOR UPDATE;
 IF NOT FOUND THEN RETURN NULL; END IF;
 stamp:=clock_timestamp();
 IF cfg.expires<=stamp THEN PERFORM public.owl_stage_member_cleanup(); RETURN NULL; END IF;
 UPDATE owl_stage_member_private.slots SET consumed=true
 WHERE slot=p_slot AND ticket=p_ticket AND binder_digest=p_binder_sha256 AND NOT consumed AND issued<=stamp AND expires>stamp
 RETURNING * INTO r;
 IF NOT FOUND THEN RETURN NULL; END IF;
 RETURN jsonb_build_object('nonceHash',r.nonce_digest,'issuedAt',floor(extract(epoch FROM r.issued))::bigint,
   'expiresAt',floor(extract(epoch FROM r.expires))::bigint,'channel',cfg.channel::text);
END $$;

-- Only AFTER verified issuer, audience, freshness, nonce and numeric id. HMAC the canonical ID
-- with a dedicated pilot secret BEFORE calling, never pass raw Telegram ID or OAuth token.
CREATE FUNCTION public.owl_stage_member_claim(p_slot text,p_channel bigint,p_gen bigint,p_ticket uuid,p_subject_tag text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE cfg owl_stage_member_private.pilot%ROWTYPE; r owl_stage_member_private.slots%ROWTYPE; stamp timestamptz;
BEGIN
 IF p_gen IS DISTINCT FROM 1 OR p_subject_tag IS NULL OR p_subject_tag !~ '^[0-9a-f]{64}$' THEN RETURN false; END IF;
 -- Serialize both slots across claims, including first simultaneous claim of the same identity.
 SELECT * INTO cfg FROM owl_stage_member_private.pilot WHERE singleton AND channel=p_channel FOR UPDATE;
 IF NOT FOUND THEN RETURN false; END IF;
 stamp:=clock_timestamp();
 IF cfg.expires<=stamp THEN PERFORM public.owl_stage_member_cleanup(); RETURN false; END IF;
 SELECT * INTO r FROM owl_stage_member_private.slots WHERE slot=p_slot AND ticket=p_ticket AND consumed
   AND issued<=stamp AND expires>stamp FOR UPDATE;
 IF NOT FOUND THEN RETURN false; END IF;
 -- Burn even a rejected claim. Never overwrite an existing bound identity.
 UPDATE owl_stage_member_private.slots SET ticket=NULL,binder_digest=NULL,nonce_digest=NULL,issued=NULL,expires=NULL,consumed=false
 WHERE slot=p_slot;
 IF (r.tag IS NOT NULL AND r.tag<>p_subject_tag) OR EXISTS
   (SELECT 1 FROM owl_stage_member_private.slots WHERE slot<>p_slot AND tag=p_subject_tag) THEN RETURN false; END IF;
 UPDATE owl_stage_member_private.slots SET tag=p_subject_tag WHERE slot=p_slot;
 RETURN true;
END $$;
REVOKE ALL ON ALL TABLES IN SCHEMA owl_stage_member_private FROM PUBLIC,owl_fixture_service;
REVOKE ALL ON FUNCTION public.owl_stage_member_cleanup(),public.owl_stage_member_begin(text,bigint,bigint,text,text),
 public.owl_stage_member_consume(text,bigint,bigint,uuid,text),
 public.owl_stage_member_claim(text,bigint,bigint,uuid,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.owl_stage_member_cleanup(),public.owl_stage_member_begin(text,bigint,bigint,text,text),
 public.owl_stage_member_consume(text,bigint,bigint,uuid,text),
 public.owl_stage_member_claim(text,bigint,bigint,uuid,text) TO owl_fixture_service;
COMMIT;
