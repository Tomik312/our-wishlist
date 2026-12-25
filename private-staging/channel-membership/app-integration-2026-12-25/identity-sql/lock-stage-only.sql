-- ADMIN ONLY on isolated connector project sjdypwutolbovmjkmcas, after explicit review.
-- Invalidate every existing lease/ticket without deleting anything; no product baseline bypass.
BEGIN;
DO $lock_stage$
BEGIN
 IF current_database()<>'postgres'
 OR (SELECT count(*) FROM owl_app_gate_private.policy WHERE singleton AND stage_ref='sjdypwutolbovmjkmcas'
     AND mode='required' AND channel_id=-1002290321735)<>1
 OR (SELECT count(*) FROM owl_stage_member_private.pilot WHERE singleton AND channel=-1002290321735)<>1
 THEN RAISE EXCEPTION 'Stage lockdown fingerprint mismatch'; END IF;
 UPDATE owl_app_gate_private.policy SET mode='locked',channel_id=NULL,generation=generation+1
 WHERE singleton AND stage_ref='sjdypwutolbovmjkmcas' AND mode='required' AND channel_id=-1002290321735;
 IF NOT FOUND THEN RAISE EXCEPTION 'Stage policy changed'; END IF;
END $lock_stage$;
COMMIT;
