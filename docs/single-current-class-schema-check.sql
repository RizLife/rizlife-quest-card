-- Run from the production Supabase SQL Editor before and after the migration.
-- This returns counts only and does not change any data.
select
  (
    select count(*)
    from pg_catalog.pg_trigger t
    join pg_catalog.pg_class c on c.oid=t.tgrelid
    join pg_catalog.pg_namespace n on n.oid=c.relnamespace
    where n.nspname='public' and t.tgenabled in ('O','A') and not t.tgisinternal
      and (c.relname,t.tgname) in (
        ('section_students','a0_single_current_membership'),
        ('pending_student_requests','a0_single_current_request'),
        ('sections','aa_single_current_section_reopening'),
        ('academic_terms','aa_single_current_term_reopening')
      )
  ) as enabled_enrollment_guards,
  (
    select count(*) from (
      select student_id
      from public.section_students
      where public.academic_section_state(section_id) in ('active','grace')
      group by student_id having count(*)>1
    ) conflicts
  ) as students_with_multiple_current_classes;
