CREATE ROLE anon NOLOGIN;
CREATE ROLE authenticated NOLOGIN;
CREATE ROLE service_role NOLOGIN;
CREATE SCHEMA auth;
CREATE TABLE auth.users(id uuid PRIMARY KEY,role text,is_anonymous boolean NOT NULL,deleted_at timestamptz,banned_until timestamptz);
CREATE TABLE auth.sessions(id uuid PRIMARY KEY,user_id uuid NOT NULL REFERENCES auth.users(id),created_at timestamptz NOT NULL DEFAULT clock_timestamp(),not_after timestamptz);
CREATE FUNCTION auth.jwt() RETURNS jsonb LANGUAGE sql STABLE AS $$
 SELECT nullif(current_setting('request.jwt.claims',true),'')::jsonb;
$$;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$
 SELECT (auth.jwt()->>'sub')::uuid;
$$;
REVOKE ALL ON SCHEMA auth FROM PUBLIC;
CREATE TABLE public.wishlist_rooms(id uuid);
CREATE TABLE public.wishlist_members(user_id uuid);
CREATE TABLE public.wishlist_items(id uuid);
CREATE TABLE public.wishlist_device_identities(user_id uuid PRIMARY KEY,telegram_id bigint NOT NULL);
CREATE TABLE public.wishlist_profiles(user_id uuid);
CREATE SCHEMA owl_owner_native_gate;
CREATE TABLE owl_owner_native_gate.binding(singleton boolean);
CREATE SCHEMA owl_owner_enrollment_proof;
CREATE TABLE owl_owner_enrollment_proof.selection(singleton boolean,uid uuid,subject_digest text,audience text);
INSERT INTO auth.users VALUES('00000000-0000-4000-8000-000000000001','authenticated',false,NULL,NULL);
INSERT INTO owl_owner_enrollment_proof.selection VALUES(true,'00000000-0000-4000-8000-000000000001',repeat('a',64),'123456789');
CREATE SCHEMA owl_stage_member_private;
CREATE TABLE owl_stage_member_private.pilot(singleton boolean,channel bigint);
CREATE TABLE owl_stage_member_private.slots(slot text);
INSERT INTO owl_stage_member_private.pilot VALUES(true,-1002290321735);
INSERT INTO owl_stage_member_private.slots VALUES('subscribed'),('unsubscribed');
