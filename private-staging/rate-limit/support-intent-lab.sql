-- Optional extension of quota-lab.sql; disposable LOCAL test only, never a migration.
BEGIN;
DO $guard$ BEGIN
 IF current_setting('owl.quota_lab',true) IS DISTINCT FROM 'local-synthetic-only'
    OR current_database() NOT LIKE 'quota_lab%' OR to_regclass('public.wishlist_items') IS NOT NULL
 THEN RAISE EXCEPTION 'expected disposable quota lab'; END IF;
END $guard$;
CREATE TABLE quota_lab.support_attempt (
 actor bigint NOT NULL, action text NOT NULL DEFAULT 'support' CHECK (action='support'),
 request_id uuid NOT NULL, payload_tag text NOT NULL CHECK (payload_tag ~ '^[0-9a-f]{64}$'),
 acknowledged boolean NOT NULL DEFAULT false, PRIMARY KEY(actor,action,request_id),
 FOREIGN KEY (actor,action,request_id) REFERENCES quota_lab.receipt(actor,action,request_id)
);
CREATE FUNCTION quota_lab.prepare_support(p_actor bigint,p_request uuid,p_tag text)
RETURNS TABLE(decision text,retry_seconds integer) LANGUAGE plpgsql VOLATILE SECURITY INVOKER
SET search_path = pg_catalog, quota_lab AS $fn$
DECLARE admission record; saved record;
BEGIN
 IF p_tag IS NULL OR p_tag !~ '^[0-9a-f]{64}$' THEN RAISE EXCEPTION 'invalid intent tag' USING ERRCODE='22023'; END IF;
 -- admit() denies invalid args or isolation and holds the actor/action lock until commit.
 SELECT * INTO STRICT admission FROM quota_lab.admit(p_actor,'support',p_request);
 CASE admission.decision
 WHEN 'limited' THEN RETURN QUERY SELECT 'limited'::text,admission.retry_seconds;
 WHEN 'new' THEN
   INSERT INTO quota_lab.support_attempt(actor,request_id,payload_tag) VALUES(p_actor,p_request,p_tag);
   RETURN QUERY SELECT 'new'::text,0;
 WHEN 'previous' THEN
   SELECT s.payload_tag,s.acknowledged INTO saved FROM quota_lab.support_attempt s
    WHERE s.actor=p_actor AND s.action='support' AND s.request_id=p_request;
   IF NOT FOUND THEN RETURN QUERY SELECT 'unconfirmed'::text,0;
   ELSIF saved.payload_tag <> p_tag THEN RETURN QUERY SELECT 'conflict'::text,0;
   ELSIF saved.acknowledged THEN RETURN QUERY SELECT 'acknowledged'::text,0;
   ELSE RETURN QUERY SELECT 'unconfirmed'::text,0; END IF;
 ELSE RAISE EXCEPTION 'unexpected admission reply'; END CASE;
END $fn$;
CREATE FUNCTION quota_lab.ack_support(p_actor bigint,p_request uuid,p_tag text)
RETURNS boolean LANGUAGE plpgsql VOLATILE SECURITY INVOKER
SET search_path = pg_catalog, quota_lab AS $fn$
BEGIN
 UPDATE quota_lab.support_attempt SET acknowledged=true
 WHERE actor=p_actor AND action='support' AND request_id=p_request AND payload_tag=p_tag;
 RETURN FOUND;
END $fn$;
REVOKE ALL ON quota_lab.support_attempt FROM PUBLIC;
REVOKE ALL ON FUNCTION quota_lab.prepare_support(bigint,uuid,text), quota_lab.ack_support(bigint,uuid,text) FROM PUBLIC;
GRANT SELECT, INSERT, UPDATE(acknowledged) ON quota_lab.support_attempt TO quota_edge_fixture;
GRANT EXECUTE ON FUNCTION quota_lab.prepare_support(bigint,uuid,text), quota_lab.ack_support(bigint,uuid,text) TO quota_edge_fixture;
COMMIT;
