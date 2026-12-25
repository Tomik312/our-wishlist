-- READ ONLY. Call connector with exact isolated project_id sjdypwutolbovmjkmcas.
-- Never use other project. This checks preserved owner/pilot catalog metadata,
-- not app admission, Realtime tenant settings, or row content. If drift, stop.
BEGIN READ ONLY;
WITH expected_proc(schema_name,name,args,owner_name,definer,acl,fingerprint,anon_exec,auth_exec,service_exec) AS (VALUES
  ('owl_owner_enrollment_proof','clock_s','','postgres',false,'{postgres=X/postgres}','a3a2990898ea8ba9a247999229e9acb7',false,false,false),
  ('owl_owner_enrollment_proof','current_selection','p_uid uuid, p_identity_id uuid','postgres',false,'{postgres=X/postgres}','11909589c19cfc0241378162f686563f',false,false,false),
  ('owl_owner_enrollment_proof','hex_ok','p text','postgres',false,'{postgres=X/postgres}','4b6d28acd6d9d1332decbb4e73e698fe',false,false,false),
  ('owl_owner_enrollment_proof','native_digest','p_uid uuid, p_identity_id uuid','postgres',false,'{postgres=X/postgres}','ea32b0215d8e6d7c4eabe5ec061b9b8d',false,false,false),
  ('owl_owner_enrollment_proof','operator_confirm','p_attempt_hash text, p_uid uuid, p_identity_id uuid, p_phrase_hash text','postgres',false,'{postgres=X/postgres}','6f0ad429936c1f2336a24abdd8595b51',false,false,false),
  ('owl_owner_enrollment_proof','operator_lookup','p_uid uuid, p_identity_id uuid, p_phrase_hash text','postgres',false,'{postgres=X/postgres}','a2e15a325f9e8d8d384ea8a611d44dca',false,false,false),
  ('owl_owner_enrollment_proof','operator_purge_expired','','postgres',false,'{postgres=X/postgres}','d3db0ba9501dc951734f069b28312006',false,false,false),
  ('owl_owner_enrollment_proof','operator_select','p_uid uuid, p_identity_id uuid, p_audience text','postgres',false,'{postgres=X/postgres}','99aee7a8f98a88a8c654c6465d8be8ea',false,false,false),
  ('owl_owner_native_gate','exact_native','b owl_owner_native_gate.binding, p_uid uuid, p_identity_id uuid, p_session_id uuid, p_actor uuid, p_digest text, p_aud text','postgres',false,'{postgres=X/postgres}','8af55340505e3f206ffe38d2716ccf4f',false,false,false),
  ('owl_owner_native_gate','operator_activate','p_uid uuid, p_identity_id uuid, p_session_id uuid, p_actor uuid, p_proof_hash text','postgres',false,'{postgres=X/postgres}','c24263104dd39460cf64663d1754368e',false,false,false),
  ('owl_owner_native_gate','operator_prepare','p_uid uuid, p_identity_id uuid, p_session_id uuid, p_actor uuid','postgres',false,'{postgres=X/postgres}','442cc7ac04ea46064d3e113d99878e73',false,false,false),
  ('owl_owner_native_gate','operator_revoke','','postgres',false,'{postgres=X/postgres}','6f1614a728653e39f8af00556a8d4791',false,false,false),
  ('owl_owner_native_gate','provider_ok','p_aud text','postgres',false,'{postgres=X/postgres}','24d3e2ab00e820b636159964cfa6a3a7',false,false,false),
  ('owl_owner_native_gate','session_created','p_uid uuid, p_session_id uuid','postgres',false,'{postgres=X/postgres}','3deb148d4f3974ba4c4b064bc4eb6e8a',false,false,false),
  ('owl_owner_native_gate','token_time_ok','p_iat bigint, p_exp bigint','postgres',false,'{postgres=X/postgres}','4046b30b214fd47ed3a0005c66ea8fe9',false,false,false),
  ('public','owl_stage_member_begin','p_slot text, p_channel bigint, p_gen bigint, p_binder_sha256 text, p_nonce_sha256 text','postgres',true,'{postgres=X/postgres,service_role=X/postgres}','d5ee66043f2c82f49c3eb4f04fdc0149',false,false,true),
  ('public','owl_stage_member_claim','p_slot text, p_channel bigint, p_gen bigint, p_ticket uuid, p_subject_tag text','postgres',true,'{postgres=X/postgres,service_role=X/postgres}','f42d910929136f17b68183c884330f72',false,false,true),
  ('public','owl_stage_member_cleanup','','postgres',true,'{postgres=X/postgres,service_role=X/postgres}','14c1a2e63938d088383832e6b0e96cb1',false,false,true),
  ('public','owl_stage_member_consume','p_slot text, p_channel bigint, p_gen bigint, p_ticket uuid, p_binder_sha256 text','postgres',true,'{postgres=X/postgres,service_role=X/postgres}','43f6a6b1f2535f23b1e5c820a876ecc9',false,false,true),
  ('public','owner_enrollment_proof_cancel','p_flow_hash text','postgres',true,'{postgres=X/postgres,service_role=X/postgres}','14d8d0070b005dda743802d5251bcb67',false,false,true),
  ('public','owner_enrollment_proof_consume','p_attempt_hash text, p_flow_hash text, p_uid uuid, p_identity_id uuid','postgres',true,'{postgres=X/postgres,service_role=X/postgres}','44f25a7568307d24c18cd41bc5051d2f',false,false,true),
  ('public','owner_enrollment_proof_create','p_attempt_hash text, p_flow_hash text, p_uid uuid, p_identity_id uuid, p_nonce text, p_issued_at bigint, p_expires_at bigint, p_origin text, p_issuer text, p_audience text','postgres',true,'{postgres=X/postgres,service_role=X/postgres}','2e1b9fca1074e19df71db454e5cf7f47',false,false,true),
  ('public','owner_enrollment_proof_finish','p_attempt_hash text, p_flow_hash text, p_uid uuid, p_identity_id uuid, p_subject_digest text, p_phrase_hash text, p_verified_at bigint, p_result_expires_at bigint','postgres',true,'{postgres=X/postgres,service_role=X/postgres}','0a298e6588f9c5787749ad8d689f918f',false,false,true),
  ('public','owner_native_gate_observe','p_uid uuid, p_identity_id uuid, p_session_id uuid, p_actor uuid, p_digest text, p_aud text, p_iat bigint, p_exp bigint','postgres',true,'{postgres=X/postgres,service_role=X/postgres}','0e08cb477a3a32afe73ab8e67844d958',false,false,true),
  ('public','owner_native_gate_probe','p_uid uuid, p_identity_id uuid, p_session_id uuid, p_actor uuid, p_digest text, p_aud text, p_iat bigint, p_exp bigint','postgres',true,'{postgres=X/postgres,service_role=X/postgres}','981c93754ec8161eb36065fb021f0656',false,false,true)
),
observed_proc AS (
 SELECT n.nspname::text,p.proname::text,pg_get_function_identity_arguments(p.oid),pg_get_userbyid(p.proowner)::text,p.prosecdef,p.proacl::text,md5(pg_get_functiondef(p.oid)),has_function_privilege('anon',p.oid,'execute'),has_function_privilege('authenticated',p.oid,'execute'),has_function_privilege('service_role',p.oid,'execute')
 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE p.prokind='f' AND (n.nspname IN ('owl_owner_enrollment_proof','owl_owner_native_gate','owl_stage_member_private') OR (n.nspname='public' AND p.proname ~ '^(owner_enrollment_proof_|owner_native_gate_|owl_stage_member_)'))
),
expected_rel(schema_name,name,kind,rls,force_rls,owner_name,acl) AS (VALUES
  ('owl_owner_enrollment_proof','attempt','r',true,false,'postgres','{postgres=arwdDxtm/postgres}'),
  ('owl_owner_enrollment_proof','selection','r',true,false,'postgres','{postgres=arwdDxtm/postgres}'),
  ('owl_owner_native_gate','binding','r',true,false,'postgres','{postgres=arwdDxtm/postgres}'),
  ('owl_stage_member_private','pilot','r',true,false,'postgres','{postgres=arwdDxtm/postgres}'),
  ('owl_stage_member_private','slots','r',true,false,'postgres','{postgres=arwdDxtm/postgres}')
),
observed_rel AS (
 SELECT n.nspname::text,c.relname::text,c.relkind::text,c.relrowsecurity,c.relforcerowsecurity,pg_get_userbyid(c.relowner)::text,c.relacl::text
 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE c.relkind IN ('r','p','v','m') AND n.nspname IN ('owl_owner_enrollment_proof','owl_owner_native_gate','owl_stage_member_private')
),
expected_schema(name,acl,anon_usage,auth_usage,service_usage) AS (VALUES
  ('owl_owner_enrollment_proof','{postgres=UC/postgres}',false,false,false),
  ('owl_owner_native_gate','{postgres=UC/postgres}',false,false,false),
  ('owl_stage_member_private','{postgres=UC/postgres}',false,false,false)
),
observed_schema AS (
 SELECT nspname::text,nspacl::text,has_schema_privilege('anon',oid,'usage'),has_schema_privilege('authenticated',oid,'usage'),has_schema_privilege('service_role',oid,'usage')
 FROM pg_namespace WHERE nspname IN ('owl_owner_enrollment_proof','owl_owner_native_gate','owl_stage_member_private')
),
diff_proc AS ((SELECT * FROM expected_proc EXCEPT SELECT * FROM observed_proc) UNION ALL (SELECT * FROM observed_proc EXCEPT SELECT * FROM expected_proc)),
diff_rel AS ((SELECT * FROM expected_rel EXCEPT SELECT * FROM observed_rel) UNION ALL (SELECT * FROM observed_rel EXCEPT SELECT * FROM expected_rel)),
diff_schema AS ((SELECT * FROM expected_schema EXCEPT SELECT * FROM observed_schema) UNION ALL (SELECT * FROM observed_schema EXCEPT SELECT * FROM expected_schema))
SELECT jsonb_build_object('owner_pilot_proc_ok',NOT EXISTS(SELECT 1 FROM diff_proc),'owner_pilot_relation_ok',NOT EXISTS(SELECT 1 FROM diff_rel),'owner_pilot_schema_ok',NOT EXISTS(SELECT 1 FROM diff_schema),
'expected_proc_count',(SELECT count(*) FROM expected_proc),'actual_proc_count',(SELECT count(*) FROM observed_proc),
'diagnostic_counts',jsonb_build_object('owner_binding',(SELECT count(*) FROM owl_owner_native_gate.binding),'owner_selection',(SELECT count(*) FROM owl_owner_enrollment_proof.selection),'owner_attempt',(SELECT count(*) FROM owl_owner_enrollment_proof.attempt),'pilot_rows',(SELECT count(*) FROM owl_stage_member_private.pilot),'pilot_slots',(SELECT count(*) FROM owl_stage_member_private.slots),'pilot_tag_rows',(SELECT count(*) FROM owl_stage_member_private.slots WHERE tag IS NOT NULL),'pilot_ticket_rows',(SELECT count(*) FROM owl_stage_member_private.slots WHERE ticket IS NOT NULL))
) AS diagnostic_catalog;
ROLLBACK;
