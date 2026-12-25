-- ADMIN ONLY, separately reviewed/approved on exact connector project sjdypwutolbovmjkmcas.
-- Run only after all app path guards are installed/audited and Stage host remains isolated.
BEGIN;
DO $activate$
BEGIN
 IF current_database()<>'postgres'
 OR (SELECT count(*) FROM auth.users)<>1 OR EXISTS(SELECT 1 FROM auth.users WHERE is_anonymous)
 OR EXISTS(SELECT 1 FROM public.wishlist_rooms) OR EXISTS(SELECT 1 FROM public.wishlist_members)
 OR EXISTS(SELECT 1 FROM public.wishlist_items) OR EXISTS(SELECT 1 FROM public.wishlist_device_identities)
 OR EXISTS(SELECT 1 FROM public.wishlist_profiles)
 OR (SELECT count(*) FROM owl_stage_member_private.pilot WHERE singleton AND channel=-1002290321735)<>1
 OR EXISTS(SELECT 1 FROM owl_owner_native_gate.binding)
 OR EXISTS(SELECT 1 FROM owl_app_gate_private.bindings)
 OR EXISTS(SELECT 1 FROM owl_app_gate_private.actor_state)
 OR (SELECT count(*) FROM owl_app_gate_private.policy WHERE singleton AND stage_ref='sjdypwutolbovmjkmcas'
       AND mode='locked' AND channel_id IS NULL AND generation=1 AND freshness_ms=300000)<>1
 THEN RAISE EXCEPTION 'Stage activation baseline mismatch'; END IF;
 -- The actual app migration must precede activation. These markers don't certify
 -- all app function logic or hosted provider settings; independent audit still required.
 IF (SELECT count(*) FROM pg_policies WHERE schemaname='public'
   AND ((tablename='wishlist_rooms' AND policyname='owl_strict_channel_rooms')
     OR (tablename='wishlist_members' AND policyname='owl_strict_channel_members')
     OR (tablename='wishlist_items' AND policyname='owl_strict_channel_items'))
   AND permissive='RESTRICTIVE' AND cmd='ALL' AND roles=ARRAY['authenticated']::name[]
   AND qual LIKE '%owl_app_gate_private.has_admission()%'
   AND with_check LIKE '%owl_app_gate_private.has_admission()%')<>3
 OR NOT EXISTS(SELECT 1 FROM pg_proc f WHERE f.oid=to_regprocedure('owl_app_gate_private.has_admission()')
      AND f.prosecdef AND f.provolatile='v'
      AND has_function_privilege('authenticated',f.oid,'EXECUTE')
      AND NOT has_function_privilege('anon',f.oid,'EXECUTE'))
 OR NOT EXISTS(SELECT 1 FROM pg_proc f WHERE f.oid=to_regprocedure('public.owl_app_gate_snapshot(uuid)')
      AND NOT f.prosecdef AND f.provolatile='v'
      AND has_function_privilege('authenticated',f.oid,'EXECUTE')
      AND NOT has_function_privilege('anon',f.oid,'EXECUTE') AND NOT has_function_privilege('service_role',f.oid,'EXECUTE')
      AND pg_get_functiondef(f.oid) LIKE '%owl_app_gate_private.has_admission()%')
 OR NOT EXISTS(SELECT 1 FROM pg_proc f WHERE f.oid=to_regprocedure('public.owl_app_gate_bind(uuid,uuid,bigint,text,bigint)')
      AND md5(f.prosrc)='427edcc914751bc0ccdd392e6d6e4da4'
      AND f.prosecdef AND has_function_privilege('service_role',f.oid,'EXECUTE')
      AND NOT has_function_privilege('authenticated',f.oid,'EXECUTE') AND NOT has_function_privilege('anon',f.oid,'EXECUTE'))
 OR EXISTS(SELECT 1 FROM pg_publication_tables WHERE schemaname='public' AND tablename='wishlist_items')
 THEN RAISE EXCEPTION 'Stage app-path or realtime publication guard missing'; END IF;
 UPDATE owl_app_gate_private.policy SET mode='required',channel_id=-1002290321735,generation=2
 WHERE singleton AND stage_ref='sjdypwutolbovmjkmcas' AND generation=1 AND mode='locked';
 IF NOT FOUND THEN RAISE EXCEPTION 'Stage policy changed'; END IF;
END $activate$;
COMMIT;
