-- LOCAL RESEARCH candidate. Not a migration, not for hosted DB or an app schema.
BEGIN;
DO $guard$ BEGIN
  IF current_setting('owl.quota_lab',true) IS DISTINCT FROM 'local-synthetic-only'
     OR current_database() NOT LIKE 'quota_lab%' OR to_regclass('public.wishlist_items') IS NOT NULL
  THEN RAISE EXCEPTION 'expected disposable quota lab'; END IF;
END $guard$;
CREATE SCHEMA quota_lab;
REVOKE ALL ON SCHEMA quota_lab FROM PUBLIC;
CREATE TABLE quota_lab.actor_action (
  actor bigint NOT NULL CHECK(actor>0), action text NOT NULL CHECK(action IN ('support','notify')),
  PRIMARY KEY(actor,action)
);
CREATE TABLE quota_lab.receipt (
  actor bigint NOT NULL, action text NOT NULL, request_id uuid NOT NULL,
  admitted_at timestamptz NOT NULL,
  PRIMARY KEY(actor,action,request_id),
  FOREIGN KEY(actor,action) REFERENCES quota_lab.actor_action(actor,action)
);
CREATE INDEX receipt_recent ON quota_lab.receipt(actor,action,admitted_at);
-- Atomic admission only. A receipt indicates a prior permission to try a send, NOT delivery.
-- An immutable request ID is scoped to the verified canonical actor and action, not the device.
CREATE FUNCTION quota_lab.admit(p_actor bigint,p_action text,p_request uuid)
RETURNS TABLE(decision text,retry_seconds integer) LANGUAGE plpgsql VOLATILE SECURITY INVOKER
SET search_path = pg_catalog, quota_lab AS $fn$
DECLARE
  now_at timestamptz; window_fast interval; window_slow interval;
  limit_fast int; limit_slow int; next_fast timestamptz; next_slow timestamptz;
BEGIN
 IF p_actor IS NULL OR p_actor<=0 OR p_request IS NULL OR p_action IS NULL OR p_action NOT IN ('support','notify')
 THEN RAISE EXCEPTION 'invalid quota operation' USING ERRCODE='22023'; END IF;
 IF current_setting('transaction_isolation') <> 'read committed' THEN
   RAISE EXCEPTION 'read committed required' USING ERRCODE='25001';
 END IF;
 -- Illustrative, unapproved thresholds. Re-evaluate on non-identifying aggregates before any launch.
 IF p_action='support' THEN window_fast:=interval '10 minutes';limit_fast:=3;window_slow:=interval '24 hours';limit_slow:=12;
 ELSE window_fast:=interval '1 minute';limit_fast:=12;window_slow:=interval '1 hour';limit_slow:=80; END IF;
 INSERT INTO quota_lab.actor_action(actor,action) VALUES(p_actor,p_action) ON CONFLICT DO NOTHING;
 PERFORM 1 FROM quota_lab.actor_action WHERE actor=p_actor AND action=p_action FOR UPDATE;
 -- Use DB clock *after* obtaining shared row lock. No Edge clock / per-process quota.
 now_at:=clock_timestamp();
 IF EXISTS(SELECT 1 FROM quota_lab.receipt WHERE actor=p_actor AND action=p_action AND request_id=p_request)
 THEN RETURN QUERY SELECT 'previous'::text,0; RETURN; END IF;
 -- The Nth most recent admission expires exactly when fewer than N remain. Denials do not add rows.
 SELECT admitted_at + window_fast INTO next_fast FROM quota_lab.receipt WHERE actor=p_actor AND action=p_action
 AND admitted_at>now_at-window_fast ORDER BY admitted_at DESC OFFSET (limit_fast-1) LIMIT 1;
 SELECT admitted_at + window_slow INTO next_slow FROM quota_lab.receipt WHERE actor=p_actor AND action=p_action
 AND admitted_at>now_at-window_slow ORDER BY admitted_at DESC OFFSET (limit_slow-1) LIMIT 1;
 IF next_fast IS NOT NULL OR next_slow IS NOT NULL THEN
  RETURN QUERY SELECT 'limited'::text, greatest(1,ceil(extract(epoch FROM (greatest(next_fast,next_slow)-now_at)))::integer); RETURN;
 END IF;
 INSERT INTO quota_lab.receipt(actor,action,request_id,admitted_at) VALUES(p_actor,p_action,p_request,now_at);
 RETURN QUERY SELECT 'new'::text,0;
END $fn$;
REVOKE ALL ON ALL TABLES IN SCHEMA quota_lab FROM PUBLIC;
REVOKE EXECUTE ON ALL FUNCTIONS IN SCHEMA quota_lab FROM PUBLIC;
-- Only disposable lab service can invoke or access records. No client role grants.
GRANT USAGE ON SCHEMA quota_lab TO quota_edge_fixture;
GRANT SELECT, INSERT ON quota_lab.receipt TO quota_edge_fixture;
GRANT SELECT, INSERT, UPDATE ON quota_lab.actor_action TO quota_edge_fixture;
GRANT EXECUTE ON FUNCTION quota_lab.admit(bigint,text,uuid) TO quota_edge_fixture;
COMMIT;
