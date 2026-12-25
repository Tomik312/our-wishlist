-- Source-only extension to gate-lab.sql in a fresh disposable PG. NOT a migration.
BEGIN;
DO $guard$ BEGIN
 IF current_database() <> 'owl_channel_gate_local_lab' OR current_user <> 'owl_fixture_owner'
    OR current_setting('owl.channel_gate_lab', true) IS DISTINCT FROM 'local-synthetic-only' THEN
   RAISE EXCEPTION 'This file belongs only in the disposable local fixture harness';
 END IF;
END $guard$;

-- A/A2 are two fixture Auth subjects bound to one account; B partner; C outsider.
-- Session 5 is unbound (browser). No real Telegram or Supabase identities.
INSERT INTO owl_fixture.subject(actor) VALUES (33);
INSERT INTO owl_fixture.binding VALUES ('00000000-0000-4000-8000-000000000004',33);
ALTER TABLE owl_fixture.binding ADD COLUMN active boolean NOT NULL DEFAULT true;
ALTER TABLE owl_fixture.binding ADD COLUMN version bigint NOT NULL DEFAULT 1;
ALTER TABLE owl_fixture.subject ADD COLUMN pending_session uuid, ADD COLUMN pending_version bigint;
ALTER TABLE owl_fixture.subject ADD CONSTRAINT fixture_ticket_context
 CHECK ((ticket IS NULL AND pending_session IS NULL AND pending_version IS NULL) OR
        (ticket IS NOT NULL AND pending_session IS NOT NULL AND pending_version IS NOT NULL));
CREATE FUNCTION owl_fixture.keep_binding_immutable() RETURNS trigger
LANGUAGE plpgsql SET search_path=pg_catalog,pg_temp AS $$
BEGIN
 IF TG_OP='DELETE' THEN RAISE EXCEPTION 'fixture binding cannot be reassigned'; END IF;
 IF NEW.actor<>OLD.actor OR NEW.session_id<>OLD.session_id THEN
  RAISE EXCEPTION 'fixture binding cannot be reassigned';
 END IF;
 NEW.version:=CASE WHEN NEW.active<>OLD.active THEN OLD.version+1 ELSE OLD.version END;
 RETURN NEW;
END $$;
CREATE TRIGGER keep_binding BEFORE UPDATE OR DELETE ON owl_fixture.binding
 FOR EACH ROW EXECUTE FUNCTION owl_fixture.keep_binding_immutable();
-- Same reservation state machine as gate-lab; also enforce immutable binding and active bit.
CREATE OR REPLACE FUNCTION owl_fixture.lock_subject(p_session uuid, p_channel bigint, p_gen bigint)
RETURNS smallint LANGUAGE plpgsql SET search_path=pg_catalog,pg_temp AS $$
DECLARE a smallint;
BEGIN
 PERFORM 1 FROM owl_fixture.policy WHERE singleton AND channel=p_channel AND generation=p_gen FOR SHARE;
 IF NOT FOUND THEN RETURN NULL; END IF;
 SELECT b.actor INTO a FROM owl_fixture.binding b WHERE b.session_id=p_session AND active FOR SHARE;
 IF NOT FOUND THEN RETURN NULL; END IF;
 PERFORM 1 FROM owl_fixture.subject WHERE actor=a FOR UPDATE;
 RETURN a;
END $$;

-- Transport adapter target: generation and fixed 300s freshness are server-configured.
-- Match callback to exact verified origin Auth binding and version, not only account.
-- A reserve/finish can expose internal epoch-ms fields to a future service-only adapter;
-- this lab keeps the previous UUID/boolean SQL signatures unchanged.
CREATE OR REPLACE FUNCTION owl_fixture.reserve(p_session uuid,p_channel bigint,p_gen bigint)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE a smallint; stamp timestamptz; t uuid; v bigint;
BEGIN
 a:=owl_fixture.lock_subject(p_session,p_channel,p_gen);
 IF a IS NULL THEN RETURN NULL; END IF;
 SELECT version INTO v FROM owl_fixture.binding WHERE session_id=p_session; -- already locked
 stamp:=clock_timestamp();
 UPDATE owl_fixture.subject SET observed_generation=p_gen,ticket=gen_random_uuid(),
   pending_session=p_session,pending_version=v,started_at=stamp,deadline=stamp+interval '5 seconds',
   lease_from=CASE WHEN observed_generation=p_gen THEN lease_from END,
   lease_until=CASE WHEN observed_generation=p_gen THEN lease_until END
 WHERE actor=a AND (observed_generation IS DISTINCT FROM p_gen OR ticket IS NULL OR deadline<=stamp)
 RETURNING ticket INTO t;
 RETURN t;
END $$;
CREATE OR REPLACE FUNCTION owl_fixture.finish(p_session uuid,p_channel bigint,p_gen bigint,p_ticket uuid,
                                  p_observation text,p_upstream_expiry timestamptz DEFAULT NULL)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE a smallint; v bigint; r owl_fixture.subject%ROWTYPE; stamp timestamptz; expires timestamptz; starts timestamptz;
BEGIN
 a:=owl_fixture.lock_subject(p_session,p_channel,p_gen);
 IF a IS NULL THEN RETURN false; END IF;
 SELECT version INTO v FROM owl_fixture.binding WHERE session_id=p_session;
 SELECT * INTO r FROM owl_fixture.subject WHERE actor=a AND observed_generation=p_gen AND ticket=p_ticket
  AND pending_session=p_session AND pending_version=v;
 IF NOT FOUND THEN RETURN false; END IF;
 stamp:=clock_timestamp();
 IF p_observation='member' AND stamp>=r.started_at AND stamp<r.deadline AND
   (p_upstream_expiry IS NULL OR isfinite(p_upstream_expiry)) THEN
  expires:=least(r.started_at+interval '300 seconds',p_upstream_expiry);
  IF stamp<expires THEN starts:=r.started_at; ELSE expires:=NULL; END IF;
 ELSIF p_observation='unavailable' OR (p_observation='member' AND stamp>=r.deadline) THEN
  -- Transient unknown or timed-out member result cannot grant or extend.
  -- Keep previously successful unexpired lease unchanged within this scope.
  IF r.lease_from<=stamp AND stamp<r.lease_until THEN
   starts:=r.lease_from; expires:=r.lease_until;
  END IF;
 END IF;
 UPDATE owl_fixture.subject SET ticket=NULL,pending_session=NULL,pending_version=NULL,started_at=NULL,deadline=NULL,
  lease_from=starts,lease_until=expires WHERE actor=a;
 RETURN coalesce(p_observation='member' AND stamp<r.deadline AND starts=r.started_at,false);
END $$;
CREATE OR REPLACE FUNCTION owl_fixture.revoke_observation(p_session uuid,p_channel bigint,p_gen bigint)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE a smallint;
BEGIN
 a:=owl_fixture.lock_subject(p_session,p_channel,p_gen);
 IF a IS NULL THEN RETURN false; END IF;
 UPDATE owl_fixture.subject SET observed_generation=p_gen,ticket=NULL,pending_session=NULL,pending_version=NULL,
   started_at=NULL,deadline=NULL,lease_from=NULL,lease_until=NULL WHERE actor=a;
 RETURN true;
END $$;

CREATE SCHEMA owl_fixture_access;
CREATE SCHEMA owl_fixture_data;
CREATE SCHEMA owl_fixture_archive;
REVOKE ALL ON SCHEMA owl_fixture_access,owl_fixture_data,owl_fixture_archive FROM PUBLIC,owl_fixture_anon,owl_fixture_authenticated,owl_fixture_service;
GRANT USAGE ON SCHEMA owl_fixture_access,owl_fixture_data TO owl_fixture_authenticated;

-- In the synthetic REST model only, the trusted test gateway injects the verified Auth uid.
-- An actual PostgREST integration MUST instead consume auth.uid() set by authenticated JWT processing.
CREATE FUNCTION owl_fixture_access.uid() RETURNS uuid
LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path=pg_catalog,pg_temp AS $$
BEGIN
 RETURN nullif(current_setting('owl.fixture_verified_uid',true),'')::uuid;
EXCEPTION WHEN invalid_text_representation THEN RETURN NULL;
END $$;
CREATE FUNCTION owl_fixture_access.has_admission() RETURNS boolean
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE generation_now bigint; a smallint; s owl_fixture.subject%ROWTYPE; ts timestamptz;
BEGIN
 -- No requested mode, channel, actor or expiry comes from the client. Policy is singleton.
 SELECT p.generation INTO generation_now FROM owl_fixture.policy p WHERE singleton FOR SHARE;
 IF NOT FOUND THEN RETURN false; END IF;
 SELECT b.actor INTO a FROM owl_fixture.binding b
  WHERE b.session_id=owl_fixture_access.uid() AND b.active FOR SHARE;
 IF NOT FOUND THEN RETURN false; END IF;
 SELECT * INTO s FROM owl_fixture.subject WHERE actor=a FOR SHARE;
 IF NOT FOUND THEN RETURN false; END IF;
 -- Time is sampled after any row-lock wait. A new request never uses a cached earlier stamp.
 ts:=clock_timestamp();
 RETURN coalesce(s.observed_generation=generation_now AND s.lease_from<=ts AND ts<s.lease_until,false);
END $$;

CREATE TABLE owl_fixture_data.rooms (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), invite_code text NOT NULL UNIQUE,
 created_by uuid NOT NULL
);
CREATE TABLE owl_fixture_data.members (
 room_id uuid NOT NULL REFERENCES owl_fixture_data.rooms(id),
 user_id uuid NOT NULL, PRIMARY KEY(room_id,user_id)
);
CREATE TABLE owl_fixture_data.items (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), room_id uuid NOT NULL REFERENCES owl_fixture_data.rooms(id),
 marker text NOT NULL CHECK(marker IN ('fixture-pair','fixture-other','fixture-insert','fixture-update'))
);
CREATE TABLE owl_fixture_archive.entries (
 room_id uuid NOT NULL REFERENCES owl_fixture_data.rooms(id),
 entry_id uuid NOT NULL, item_id uuid NOT NULL,
 marker text CHECK(marker IN ('fixture-pair','fixture-other','fixture-insert','fixture-update')),
 PRIMARY KEY(room_id,entry_id)
);

INSERT INTO owl_fixture_data.rooms VALUES
 ('00000000-0000-4000-8000-000000100001','FIXTURE-PAIR','00000000-0000-4000-8000-000000000001'),
 ('00000000-0000-4000-8000-000000100002','FIXTURE-OTHER','00000000-0000-4000-8000-000000000004');
INSERT INTO owl_fixture_data.members VALUES
 ('00000000-0000-4000-8000-000000100001','00000000-0000-4000-8000-000000000001'),
 ('00000000-0000-4000-8000-000000100001','00000000-0000-4000-8000-000000000002'),
 ('00000000-0000-4000-8000-000000100001','00000000-0000-4000-8000-000000000003'),
 ('00000000-0000-4000-8000-000000100002','00000000-0000-4000-8000-000000000004');
INSERT INTO owl_fixture_data.items VALUES
 ('00000000-0000-4000-8000-000000200001','00000000-0000-4000-8000-000000100001','fixture-pair'),
 ('00000000-0000-4000-8000-000000200002','00000000-0000-4000-8000-000000100002','fixture-other');
INSERT INTO owl_fixture_archive.entries VALUES
 ('00000000-0000-4000-8000-000000100001','00000000-0000-4000-8000-000000300001',
 '00000000-0000-4000-8000-000000200003','fixture-pair');

ALTER TABLE owl_fixture_data.rooms ENABLE ROW LEVEL SECURITY;
ALTER TABLE owl_fixture_data.members ENABLE ROW LEVEL SECURITY;
ALTER TABLE owl_fixture_data.items ENABLE ROW LEVEL SECURITY;
ALTER TABLE owl_fixture_archive.entries ENABLE ROW LEVEL SECURITY;
-- Positive room entitlements model the existing policies. A separate RESTRICTIVE policy
-- ensures admission is ANDed, not accidentally ORed, with all permissive policies.
CREATE POLICY own_membership ON owl_fixture_data.members FOR SELECT TO owl_fixture_authenticated
 USING(user_id=(SELECT owl_fixture_access.uid()));
CREATE POLICY own_room ON owl_fixture_data.rooms FOR SELECT TO owl_fixture_authenticated
 USING(EXISTS(SELECT 1 FROM owl_fixture_data.members m WHERE m.room_id=rooms.id AND m.user_id=(SELECT owl_fixture_access.uid())));
CREATE POLICY member_item ON owl_fixture_data.items FOR ALL TO owl_fixture_authenticated
 USING(EXISTS(SELECT 1 FROM owl_fixture_data.members m WHERE m.room_id=items.room_id AND m.user_id=(SELECT owl_fixture_access.uid())))
 WITH CHECK(EXISTS(SELECT 1 FROM owl_fixture_data.members m WHERE m.room_id=items.room_id AND m.user_id=(SELECT owl_fixture_access.uid())));
CREATE POLICY admission_room ON owl_fixture_data.rooms AS RESTRICTIVE FOR ALL TO owl_fixture_authenticated
 USING((SELECT owl_fixture_access.has_admission())) WITH CHECK((SELECT owl_fixture_access.has_admission()));
CREATE POLICY admission_member ON owl_fixture_data.members AS RESTRICTIVE FOR ALL TO owl_fixture_authenticated
 USING((SELECT owl_fixture_access.has_admission())) WITH CHECK((SELECT owl_fixture_access.has_admission()));
CREATE POLICY admission_item ON owl_fixture_data.items AS RESTRICTIVE FOR ALL TO owl_fixture_authenticated
 USING((SELECT owl_fixture_access.has_admission())) WITH CHECK((SELECT owl_fixture_access.has_admission()));

-- Definer RPCs run with owner privilege and DO NOT rely on restrictive RLS.
CREATE FUNCTION owl_fixture_access.guard_room(p_room uuid) RETURNS boolean
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
BEGIN
 IF NOT owl_fixture_access.has_admission() THEN RETURN false; END IF;
 PERFORM 1 FROM owl_fixture_data.members WHERE room_id=p_room AND user_id=owl_fixture_access.uid() FOR KEY SHARE;
 IF NOT FOUND THEN RETURN false; END IF;
 RETURN owl_fixture_access.has_admission();
END $$;

CREATE FUNCTION owl_fixture_data.create_room() RETURNS uuid
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE r uuid;
BEGIN
 IF NOT owl_fixture_access.has_admission() THEN RETURN NULL; END IF;
 INSERT INTO owl_fixture_data.rooms(invite_code,created_by) VALUES ('FIXTURE-'||gen_random_uuid()::text,owl_fixture_access.uid()) RETURNING id INTO r;
 INSERT INTO owl_fixture_data.members VALUES (r,owl_fixture_access.uid());
 RETURN r;
END $$;
CREATE FUNCTION owl_fixture_data.join_room(p_invite_code text) RETURNS uuid
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE r uuid; a smallint; n bigint;
BEGIN
 IF NOT owl_fixture_access.has_admission() THEN RETURN NULL; END IF;
 SELECT id INTO r FROM owl_fixture_data.rooms WHERE invite_code=p_invite_code FOR UPDATE;
 IF NOT FOUND OR NOT owl_fixture_access.has_admission() THEN RETURN NULL; END IF;
 SELECT actor INTO a FROM owl_fixture.binding WHERE session_id=owl_fixture_access.uid();
 IF EXISTS(SELECT 1 FROM owl_fixture_data.members m JOIN owl_fixture.binding b ON b.session_id=m.user_id WHERE m.room_id=r AND b.actor=a) THEN
  INSERT INTO owl_fixture_data.members VALUES (r,owl_fixture_access.uid()) ON CONFLICT DO NOTHING; RETURN r;
 END IF;
 SELECT count(DISTINCT b.actor) INTO n FROM owl_fixture_data.members m JOIN owl_fixture.binding b ON b.session_id=m.user_id WHERE m.room_id=r;
 IF n>=2 THEN RETURN NULL; END IF;
 INSERT INTO owl_fixture_data.members VALUES (r,owl_fixture_access.uid()) ON CONFLICT DO NOTHING;
 RETURN r;
END $$;

CREATE FUNCTION owl_fixture_data.trash_available(p_room uuid) RETURNS boolean
LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
 SELECT owl_fixture_access.guard_room(p_room);
$$;
-- Explicit gate for privileged archive helper, before comparing even existing receipts.
CREATE FUNCTION owl_fixture_access.archive_state(p_room uuid,p_entry uuid) RETURNS owl_fixture_archive.entries
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE ar owl_fixture_archive.entries%ROWTYPE;
BEGIN
 IF NOT owl_fixture_access.guard_room(p_room) THEN RETURN NULL; END IF;
 SELECT * INTO ar FROM owl_fixture_archive.entries WHERE room_id=p_room AND entry_id=p_entry;
 RETURN ar;
END $$;
CREATE FUNCTION owl_fixture_data.list_trash(p_room uuid) RETURNS TABLE(entry_id uuid,marker text)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
BEGIN
 IF NOT owl_fixture_access.guard_room(p_room) THEN RETURN; END IF;
 RETURN QUERY SELECT ar.entry_id,ar.marker FROM owl_fixture_archive.entries ar WHERE ar.room_id=p_room AND ar.marker IS NOT NULL;
END $$;
CREATE FUNCTION owl_fixture_data.move_to_trash(p_room uuid,p_item uuid,p_entry uuid) RETURNS text
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE ar owl_fixture_archive.entries%ROWTYPE; value text;
BEGIN
 IF p_item IS NULL OR p_entry IS NULL OR NOT owl_fixture_access.guard_room(p_room) THEN RETURN 'unavailable'; END IF;
 -- Serialize by receipt scope. Do not rely on browser promises; no network under locks.
 PERFORM pg_advisory_xact_lock(hashtextextended('fixture-trash/'||p_room::text||'/'||p_entry::text,0));
 IF NOT owl_fixture_access.guard_room(p_room) THEN RETURN 'unavailable'; END IF;
 ar:=owl_fixture_access.archive_state(p_room,p_entry);
 IF NOT owl_fixture_access.has_admission() THEN RETURN 'unavailable'; END IF;
 IF ar.item_id IS NOT NULL THEN
  IF ar.item_id<>p_item THEN RETURN 'conflict'; END IF;
  RETURN CASE WHEN ar.marker IS NULL THEN 'restored' ELSE 'moved' END;
 END IF;
 DELETE FROM owl_fixture_data.items WHERE room_id=p_room AND id=p_item RETURNING marker INTO value;
 IF NOT FOUND THEN RETURN 'unavailable'; END IF;
 INSERT INTO owl_fixture_archive.entries(room_id,entry_id,item_id,marker) VALUES(p_room,p_entry,p_item,value);
 RETURN 'moved';
END $$;
CREATE FUNCTION owl_fixture_data.restore_from_trash(p_room uuid,p_entry uuid) RETURNS text
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE ar owl_fixture_archive.entries%ROWTYPE;
BEGIN
 IF p_entry IS NULL OR NOT owl_fixture_access.guard_room(p_room) THEN RETURN 'unavailable'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('fixture-trash/'||p_room::text||'/'||p_entry::text,0));
 IF NOT owl_fixture_access.guard_room(p_room) THEN RETURN 'unavailable'; END IF;
 ar:=owl_fixture_access.archive_state(p_room,p_entry);
 IF NOT owl_fixture_access.has_admission() THEN RETURN 'unavailable'; END IF;
 IF ar.item_id IS NULL THEN RETURN 'unavailable'; END IF;
 IF ar.marker IS NULL THEN RETURN 'restored'; END IF;
 INSERT INTO owl_fixture_data.items(id,room_id,marker) VALUES(ar.item_id,p_room,ar.marker) ON CONFLICT DO NOTHING;
 IF NOT FOUND THEN RETURN 'conflict'; END IF;
 UPDATE owl_fixture_archive.entries SET marker=NULL WHERE room_id=p_room AND entry_id=p_entry;
 RETURN 'restored';
END $$;

REVOKE ALL ON ALL TABLES IN SCHEMA owl_fixture_access,owl_fixture_data,owl_fixture_archive FROM PUBLIC,owl_fixture_anon,owl_fixture_authenticated,owl_fixture_service;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA owl_fixture_access,owl_fixture_data,owl_fixture_archive FROM PUBLIC,owl_fixture_anon,owl_fixture_authenticated,owl_fixture_service;
GRANT SELECT ON owl_fixture_data.rooms,owl_fixture_data.members TO owl_fixture_authenticated;
GRANT SELECT,INSERT,UPDATE,DELETE ON owl_fixture_data.items TO owl_fixture_authenticated;
GRANT EXECUTE ON FUNCTION owl_fixture_access.uid(),owl_fixture_access.has_admission(),
 owl_fixture_data.create_room(),owl_fixture_data.join_room(text),owl_fixture_data.trash_available(uuid),
 owl_fixture_data.list_trash(uuid),owl_fixture_data.move_to_trash(uuid,uuid,uuid),owl_fixture_data.restore_from_trash(uuid,uuid)
 TO owl_fixture_authenticated;
COMMIT;
