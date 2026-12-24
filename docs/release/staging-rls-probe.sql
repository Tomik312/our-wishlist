-- Rollback-only security probe. Do not execute against production.
-- Verify the intended isolated Supabase project in the connector/SQL editor first.
-- In an explicit transaction, set LOCAL owl.qa.allow_staging = 'rollback-only-confirmed-staging';
-- then run this block. It creates only temporary synthetic records inside one
-- forced rollback subtransaction. No outbound traffic or persistent role grants.
-- JWT claims are simulated in SQL; this is not a real Auth/Realtime/Telegram test.

DO $qa$
DECLARE
  u1 uuid := gen_random_uuid(); u2 uuid := gen_random_uuid(); u3 uuid := gen_random_uuid(); u4 uuid := gen_random_uuid();
  ra uuid := gen_random_uuid(); rb uuid := gen_random_uuid(); w1 uuid := gen_random_uuid(); w2 uuid := gen_random_uuid();
  affected bigint; denied boolean;
BEGIN
  IF current_setting('owl.qa.allow_staging', true) IS DISTINCT FROM 'rollback-only-confirmed-staging'
    OR to_regclass('owl_owner_enrollment_proof.selection') IS NULL
    OR to_regclass('owl_owner_enrollment_proof.attempt') IS NULL THEN
    RAISE EXCEPTION 'Refusing to run without explicit isolated Staging attestation';
  END IF;
  BEGIN
    INSERT INTO auth.users(id) VALUES (u1),(u2),(u3),(u4);
    INSERT INTO public.wishlist_rooms(id,invite_code,created_by) VALUES (ra,left(upper(replace(ra::text,'-','')),10),u1),(rb,left(upper(replace(rb::text,'-','')),10),u3);
    INSERT INTO public.wishlist_members(room_id,user_id) VALUES (ra,u1),(ra,u2),(rb,u3);
    PERFORM set_config('request.jwt.claim.sub',u1::text,true);
    PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',u1::text,'role','authenticated')::text,true);
    SET LOCAL ROLE authenticated;
    IF auth.uid() IS DISTINCT FROM u1 THEN RAISE EXCEPTION 'fixture UID mismatch'; END IF;
    IF (SELECT count(*) FROM public.wishlist_rooms WHERE id IN (ra,rb)) <> 1 THEN RAISE EXCEPTION 'owner room isolation'; END IF;
    IF (SELECT count(*) FROM public.wishlist_members WHERE room_id IN (ra,rb)) <> 1 THEN RAISE EXCEPTION 'membership isolation'; END IF;
    INSERT INTO public.wishlist_items(id,room_id,text) VALUES (w1,ra,'synthetic rollback-only QA');
    IF (SELECT count(*) FROM public.wishlist_items WHERE id=w1) <> 1 THEN RAISE EXCEPTION 'member create/read'; END IF;
    denied:=false;
    BEGIN INSERT INTO public.wishlist_items(id,room_id,text) VALUES(w2,rb,'synthetic denied QA');
    EXCEPTION WHEN insufficient_privilege THEN denied:=true; END;
    IF NOT denied THEN RAISE EXCEPTION 'cross-room insert permitted'; END IF;
    denied:=false;
    BEGIN UPDATE public.wishlist_items SET room_id=rb WHERE id=w1;
    EXCEPTION WHEN insufficient_privilege THEN denied:=true; END;
    IF NOT denied THEN RAISE EXCEPTION 'cross-room move permitted'; END IF;
    RESET ROLE;
    PERFORM set_config('request.jwt.claim.sub',u2::text,true);
    PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',u2::text,'role','authenticated')::text,true);
    SET LOCAL ROLE authenticated;
    IF auth.uid() IS DISTINCT FROM u2 OR (SELECT count(*) FROM public.wishlist_items WHERE id=w1)<>1 THEN RAISE EXCEPTION 'partner cannot read'; END IF;
    UPDATE public.wishlist_items SET done=true WHERE id=w1;
    GET DIAGNOSTICS affected=ROW_COUNT;
    IF affected<>1 THEN RAISE EXCEPTION 'partner update failed'; END IF;
    RESET ROLE;
    PERFORM set_config('request.jwt.claim.sub',u1::text,true);
    PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',u1::text,'role','authenticated')::text,true);
    SET LOCAL ROLE authenticated;
    IF (SELECT count(*) FROM public.wishlist_items WHERE id=w1 AND done)<>1 THEN RAISE EXCEPTION 'partner update not visible'; END IF;
    RESET ROLE;
    PERFORM set_config('request.jwt.claim.sub',u3::text,true);
    PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',u3::text,'role','authenticated')::text,true);
    SET LOCAL ROLE authenticated;
    IF (SELECT count(*) FROM public.wishlist_rooms WHERE id IN(ra,rb))<>1 OR (SELECT count(*) FROM public.wishlist_rooms WHERE id=ra)<>0 THEN RAISE EXCEPTION 'other pair room leak'; END IF;
    IF (SELECT count(*) FROM public.wishlist_items WHERE id=w1)<>0 THEN RAISE EXCEPTION 'other pair wish leak'; END IF;
    UPDATE public.wishlist_items SET done=false WHERE id=w1; GET DIAGNOSTICS affected=ROW_COUNT;
    IF affected<>0 THEN RAISE EXCEPTION 'other pair update permitted'; END IF;
    DELETE FROM public.wishlist_items WHERE id=w1; GET DIAGNOSTICS affected=ROW_COUNT;
    IF affected<>0 THEN RAISE EXCEPTION 'other pair delete permitted'; END IF;
    INSERT INTO public.wishlist_items(id,room_id,text) VALUES(w2,rb,'synthetic separate room QA');
    IF (SELECT count(*) FROM public.wishlist_items WHERE id IN(w1,w2))<>1 THEN RAISE EXCEPTION 'separate room visibility'; END IF;
    RESET ROLE;
    PERFORM set_config('request.jwt.claim.sub',u4::text,true);
    PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',u4::text,'role','authenticated')::text,true);
    SET LOCAL ROLE authenticated;
    IF (SELECT count(*) FROM public.wishlist_items WHERE id IN(w1,w2))<>0 THEN RAISE EXCEPTION 'outsider row leak'; END IF;
    denied:=false;
    BEGIN INSERT INTO public.wishlist_members(room_id,user_id) VALUES(ra,u4);
    EXCEPTION WHEN insufficient_privilege THEN denied:=true; END;
    IF NOT denied THEN RAISE EXCEPTION 'outsider membership self-grant'; END IF;
    RESET ROLE;
    SET LOCAL ROLE anon;
    denied:=false;
    BEGIN PERFORM 1 FROM public.wishlist_items WHERE id=w1;
    EXCEPTION WHEN insufficient_privilege THEN denied:=true; END;
    IF NOT denied THEN RAISE EXCEPTION 'anonymous direct read allowed'; END IF;
    RESET ROLE;
    PERFORM set_config('request.jwt.claim.sub',u2::text,true);
    PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',u2::text,'role','authenticated')::text,true);
    SET LOCAL ROLE authenticated;
    DELETE FROM public.wishlist_items WHERE id=w1; GET DIAGNOSTICS affected=ROW_COUNT;
    IF affected<>1 THEN RAISE EXCEPTION 'partner delete failed'; END IF;
    RESET ROLE;
    RAISE SQLSTATE 'PZ001' USING MESSAGE='intentional rollback of every synthetic fixture';
  EXCEPTION WHEN SQLSTATE 'PZ001' THEN
    NULL; -- PL/pgSQL rolls back all writes in the nested block here.
  END;
  IF EXISTS(SELECT 1 FROM auth.users WHERE id IN (u1,u2,u3,u4))
     OR EXISTS(SELECT 1 FROM public.wishlist_rooms WHERE id IN(ra,rb))
     OR EXISTS(SELECT 1 FROM public.wishlist_items WHERE id IN(w1,w2))
  THEN RAISE EXCEPTION 'rollback fixture residue'; END IF;
END $qa$;
