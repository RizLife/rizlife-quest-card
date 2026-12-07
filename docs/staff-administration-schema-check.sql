-- Metadata-only check for the Supabase SQL Editor. It reads no academic rows.
begin transaction read only;

select to_regclass('supabase_migrations.schema_migrations') as migration_ledger;
-- If the ledger exists, run this separately to list CLI-tracked migrations:
-- select version, name from supabase_migrations.schema_migrations order by version;

select n.nspname as schema_name, c.relname, c.relkind,
       pg_get_userbyid(c.relowner) as owner, c.relrowsecurity,
       has_table_privilege('anon', c.oid, 'SELECT') as anon_read,
       has_table_privilege('authenticated', c.oid, 'SELECT') as signed_in_read,
       has_table_privilege('service_role', c.oid, 'SELECT') as service_read,
       has_table_privilege('anon', c.oid, 'INSERT,UPDATE,DELETE') as anon_write,
       has_table_privilege('authenticated', c.oid, 'INSERT,UPDATE,DELETE') as signed_in_write,
       has_table_privilege('service_role', c.oid, 'INSERT,UPDATE,DELETE') as service_write,
       array_agg(a.attname order by a.attnum) as columns
from pg_class c join pg_namespace n on n.oid=c.relnamespace
join pg_attribute a on a.attrelid=c.oid and a.attnum>0 and not a.attisdropped
where (n.nspname='public' and c.relname in (
  'profiles','sections','submissions','section_students','faculty_latest_attempts',
  'faculty_review_index','faculty_enrollment_index','pending_student_requests',
  'section_masterlists','section_masterlist_entries','enrollment_audit','academic_terms',
  'academic_holds','lifecycle_admins','lifecycle_audit','evidence_retention',
  'evidence_cleanup_queue','scholar_certificates','scholar_catalog_audit','staff_administration_grants'
)) or (n.nspname='storage' and c.relname='objects')
group by n.nspname,c.oid order by n.nspname,c.relname;

select p.oid::regprocedure as signature, pg_get_userbyid(p.proowner) as owner,
       p.prosecdef as security_definer, p.proconfig,
       has_function_privilege('anon',p.oid,'EXECUTE') as anon_execute,
       has_function_privilege('authenticated',p.oid,'EXECUTE') as signed_in_execute,
       has_function_privilege('service_role',p.oid,'EXECUTE') as service_execute
from pg_proc p join pg_namespace n on n.oid=p.pronamespace
where n.nspname='public' and p.proname in (
  'faculty_review_catalog','faculty_scholar_rankings','enrollment_workspace','enrollment_import','enrollment_decide',
  'guard_submission_evidence','guard_academic_write','guard_academic_delete','academic_section_state','lifecycle_manage',
  'evidence_reserve_upload','evidence_cleanup_claim','evidence_cleanup_authorize',
  'staff_administration_allowed','staff_administration_read'
) order by p.oid::regprocedure::text;

select schemaname,tablename,policyname,permissive,roles,cmd,qual,with_check
from pg_policies
where (schemaname='storage' and tablename='objects') or (schemaname='public' and tablename in (
  'submissions','section_masterlists','evidence_cleanup_queue','staff_administration_grants'
)) order by schemaname,tablename,policyname;

select event_object_table,trigger_name,event_manipulation,action_statement
from information_schema.triggers
where trigger_schema='public' and event_object_table in ('profiles','sections','submissions','pending_student_requests')
order by event_object_table,trigger_name,event_manipulation;

rollback;
