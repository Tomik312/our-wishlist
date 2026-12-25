-- Source-only fixture, NOT a Supabase migration. See run-lab.py.
BEGIN;
DO $guard$ BEGIN
 IF current_database() <> 'owl_channel_gate_local_lab' OR current_user <> 'owl_fixture_owner'
    OR current_setting('owl.channel_gate_lab', true) IS DISTINCT FROM 'local-synthetic-only' THEN
   RAISE EXCEPTION 'This file belongs only in the disposable local fixture harness';
 END IF;
END $guard$;
CREATE SCHEMA owl_fixture AUTHORIZATION owl_fixture_owner;
REVOKE ALL ON SCHEMA owl_fixture FROM PUBLIC;
-- Remove PostgreSQL's implicit EXECUTE grant for new owner functions, in this lab DB.
ALTER DEFAULT PRIVILEGES REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;

CREATE TABLE owl_fixture.policy (
 singleton boolean PRIMARY KEY CHECK (singleton),
 channel bigint NOT NULL CHECK(channel < 0),
 generation bigint NOT NULL CHECK(generation > 0)
);
INSERT INTO owl_fixture.policy VALUES (true, -900001, 1);
CREATE FUNCTION owl_fixture.forward_generation() RETURNS trigger LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp AS $$
BEGIN
 IF NEW.generation <= OLD.generation THEN RAISE EXCEPTION 'generation must increase'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER forward_generation BEFORE UPDATE ON owl_fixture.policy
 FOR EACH ROW EXECUTE FUNCTION owl_fixture.forward_generation();

-- Subject IDs and session UUIDs here are synthetic labels, not Telegram or auth.users records.
CREATE TABLE owl_fixture.subject (
 actor smallint PRIMARY KEY,
 observed_generation bigint,
 ticket uuid,
 started_at timestamptz,
 deadline timestamptz,
 lease_from timestamptz,
 lease_until timestamptz,
 CHECK ((ticket IS NULL AND started_at IS NULL AND deadline IS NULL) OR
        (ticket IS NOT NULL AND started_at IS NOT NULL AND deadline IS NOT NULL AND deadline > started_at)),
 CHECK ((lease_from IS NULL AND lease_until IS NULL) OR
        (lease_from IS NOT NULL AND lease_until IS NOT NULL AND lease_until > lease_from))
);
INSERT INTO owl_fixture.subject(actor) VALUES (11),(22);
CREATE TABLE owl_fixture.binding (session_id uuid PRIMARY KEY, actor smallint NOT NULL REFERENCES owl_fixture.subject);
INSERT INTO owl_fixture.binding VALUES
 ('00000000-0000-4000-8000-000000000001',11), ('00000000-0000-4000-8000-000000000002',11),
 ('00000000-0000-4000-8000-000000000003',22);
CREATE TABLE owl_fixture.marker (value text PRIMARY KEY CHECK (value = 'synthetic-only'));
INSERT INTO owl_fixture.marker VALUES ('synthetic-only');
-- Independent entitlement: being a subscriber alone does not grant this marker.
CREATE TABLE owl_fixture.entitlement (actor smallint PRIMARY KEY REFERENCES owl_fixture.subject, marker text NOT NULL REFERENCES owl_fixture.marker);
INSERT INTO owl_fixture.entitlement VALUES (11,'synthetic-only');

-- Lock order: current policy then enrolled subject. No network calls, no lazy enrollment.
CREATE FUNCTION owl_fixture.lock_subject(p_session uuid, p_channel bigint, p_gen bigint)
RETURNS smallint LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE a smallint;
BEGIN
 PERFORM 1 FROM owl_fixture.policy WHERE singleton AND channel=p_channel AND generation=p_gen FOR SHARE;
 IF NOT FOUND THEN RETURN NULL; END IF;
 SELECT s.actor INTO a FROM owl_fixture.binding AS b JOIN owl_fixture.subject AS s USING (actor)
  WHERE b.session_id=p_session FOR UPDATE OF s;
 RETURN a;
END $$;

CREATE FUNCTION owl_fixture.reserve(p_session uuid,p_channel bigint,p_gen bigint)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE a smallint; stamp timestamptz; t uuid;
BEGIN
 a := owl_fixture.lock_subject(p_session,p_channel,p_gen);
 IF a IS NULL THEN RETURN NULL; END IF;
 stamp := clock_timestamp();
 UPDATE owl_fixture.subject SET observed_generation=p_gen, ticket=gen_random_uuid(),
   started_at=stamp, deadline=stamp + interval '5 seconds',
   lease_from=CASE WHEN observed_generation=p_gen THEN lease_from END,
   lease_until=CASE WHEN observed_generation=p_gen THEN lease_until END
 WHERE actor=a AND (observed_generation IS DISTINCT FROM p_gen OR ticket IS NULL OR deadline <= stamp)
 RETURNING ticket INTO t;
 RETURN t;
END $$;

-- Trust boundary: called ONLY by the test service after server-side binding & observation.
-- NULL expiry means absent. Unrecognized statuses, stale deadlines and invalid expiries deny.
CREATE FUNCTION owl_fixture.finish(p_session uuid,p_channel bigint,p_gen bigint,p_ticket uuid,
                                  p_observation text,p_upstream_expiry timestamptz DEFAULT NULL)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE a smallint; r owl_fixture.subject%ROWTYPE; stamp timestamptz; expires timestamptz;
BEGIN
 a := owl_fixture.lock_subject(p_session,p_channel,p_gen);
 IF a IS NULL THEN RETURN false; END IF;
 SELECT * INTO r FROM owl_fixture.subject WHERE actor=a AND observed_generation=p_gen AND ticket=p_ticket;
 IF NOT FOUND THEN RETURN false; END IF;
 stamp := clock_timestamp();
 IF p_observation='member' AND stamp >= r.started_at AND stamp < r.deadline
   AND (p_upstream_expiry IS NULL OR isfinite(p_upstream_expiry)) THEN
  expires := least(r.started_at + interval '30 seconds', p_upstream_expiry);
  IF stamp >= expires THEN expires := NULL; END IF;
 END IF;
 UPDATE owl_fixture.subject SET ticket=NULL, started_at=NULL, deadline=NULL,
  lease_from=CASE WHEN expires IS NOT NULL THEN r.started_at END, lease_until=expires WHERE actor=a;
 RETURN expires IS NOT NULL;
END $$;

CREATE FUNCTION owl_fixture.revoke_observation(p_session uuid,p_channel bigint,p_gen bigint)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE a smallint;
BEGIN
 a := owl_fixture.lock_subject(p_session,p_channel,p_gen);
 IF a IS NULL THEN RETURN false; END IF;
 UPDATE owl_fixture.subject SET observed_generation=p_gen,ticket=NULL,started_at=NULL,deadline=NULL,lease_from=NULL,lease_until=NULL
 WHERE actor=a;
 RETURN true;
END $$;

CREATE FUNCTION owl_fixture.read_marker(p_session uuid,p_channel bigint,p_gen bigint)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE a smallint; stamp timestamptz; v text;
BEGIN
 a := owl_fixture.lock_subject(p_session,p_channel,p_gen);
 IF a IS NULL THEN RETURN NULL; END IF;
 stamp := clock_timestamp();
 SELECT m.value INTO v FROM owl_fixture.subject s JOIN owl_fixture.entitlement e USING (actor)
  JOIN owl_fixture.marker AS m ON m.value=e.marker
 WHERE s.actor=a AND s.observed_generation=p_gen AND s.lease_from<=stamp AND s.lease_until>stamp;
 RETURN v;
END $$;
REVOKE ALL ON ALL TABLES IN SCHEMA owl_fixture FROM PUBLIC, owl_fixture_service;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA owl_fixture FROM PUBLIC, owl_fixture_service;
GRANT USAGE ON SCHEMA owl_fixture TO owl_fixture_service;
GRANT EXECUTE ON FUNCTION owl_fixture.reserve(uuid,bigint,bigint),
 owl_fixture.finish(uuid,bigint,bigint,uuid,text,timestamptz),
 owl_fixture.revoke_observation(uuid,bigint,bigint), owl_fixture.read_marker(uuid,bigint,bigint) TO owl_fixture_service;
COMMIT;
