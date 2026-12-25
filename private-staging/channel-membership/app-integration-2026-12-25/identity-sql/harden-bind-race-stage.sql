-- Stage-only follow-up: exact installed original bind function, locked and empty.
-- Apply separately to exact project sjdypwutolbovmjkmcas after review; no activation.
BEGIN;
DO $bind_guard$
BEGIN
 IF current_database()<>'postgres'
 OR (SELECT count(*) FROM owl_app_gate_private.policy WHERE singleton AND stage_ref='sjdypwutolbovmjkmcas'
     AND mode='locked' AND channel_id IS NULL AND generation=1 AND freshness_ms=300000)<>1
 OR (SELECT count(*) FROM auth.users)<>1 OR EXISTS(SELECT 1 FROM auth.users WHERE is_anonymous)
 OR EXISTS(SELECT 1 FROM owl_app_gate_private.actors) OR EXISTS(SELECT 1 FROM owl_app_gate_private.bindings)
 OR EXISTS(SELECT 1 FROM owl_app_gate_private.receipts) OR EXISTS(SELECT 1 FROM owl_app_gate_private.uid_identity)
 OR EXISTS(SELECT 1 FROM owl_app_gate_private.actor_state)
 OR EXISTS(SELECT 1 FROM public.wishlist_device_identities)
 OR EXISTS(SELECT 1 FROM owl_owner_native_gate.binding)
 OR (SELECT count(*) FROM owl_stage_member_private.pilot WHERE singleton AND channel=-1002290321735)<>1
 OR NOT EXISTS(SELECT 1 FROM pg_proc f WHERE f.oid=to_regprocedure('public.owl_app_gate_bind(uuid,uuid,bigint,text,bigint)')
   AND md5(pg_get_functiondef(f.oid))='8e82b22685abd199fef5abb03b8cf12e'
   AND md5(f.prosrc)='27944f9b9119e06b5caed49e313767d6'
   AND f.prosecdef AND f.provolatile='v'
   AND has_function_privilege('service_role',f.oid,'EXECUTE')
   AND NOT has_function_privilege('authenticated',f.oid,'EXECUTE') AND NOT has_function_privilege('anon',f.oid,'EXECUTE'))
 THEN RAISE EXCEPTION 'Stage bind hardening baseline mismatch'; END IF;
END $bind_guard$;
CREATE OR REPLACE FUNCTION public.owl_app_gate_bind(p_uid uuid,p_session_id uuid,p_telegram_id bigint,p_receipt_digest text,p_auth_date bigint)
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
 -- Re-read immutable UID mapping AFTER serialization. A different signed
 -- identity can race from another current session of the same anonymous UID.
 -- The loser must not consume a pilot actor slot or retain its receipt.
 stamp:=owl_app_gate_private.clock_ms();
 IF owl_app_gate_private.live_session(p_uid,p_session_id,stamp) IS DISTINCT FROM live
 OR p_auth_date>stamp/1000+30 OR p_auth_date<=stamp/1000-86400 THEN RETURN NULL; END IF;
 IF EXISTS (SELECT 1 FROM public.wishlist_device_identities d WHERE d.user_id=p_uid AND d.telegram_id IS DISTINCT FROM p_telegram_id)
 OR EXISTS (SELECT 1 FROM owl_app_gate_private.uid_identity m JOIN owl_app_gate_private.actors a USING(actor_key)
            WHERE m.uid=p_uid AND a.telegram_id<>p_telegram_id) THEN
  UPDATE owl_app_gate_private.bindings SET revoked=true,version=version+1
   WHERE session_id=p_session_id AND uid=p_uid AND NOT revoked;
  RETURN NULL;
 END IF;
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

REVOKE ALL ON FUNCTION public.owl_app_gate_bind(uuid,uuid,bigint,text,bigint) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.owl_app_gate_bind(uuid,uuid,bigint,text,bigint) TO service_role;
COMMIT;
