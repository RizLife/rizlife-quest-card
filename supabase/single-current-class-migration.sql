-- Apply after academic-lifecycle-migration.sql. Existing enrollment rows are preserved.
begin;
set local lock_timeout = '5s';

-- A term update already holds an exclusive row lock. Enrollment and section
-- changes hold a compatible shared lock until commit. Fail promptly if a term
-- is changing so a class or student lock cannot trap the competing transaction.
create or replace function public.lock_current_class_terms(p_terms bigint[])
returns void language plpgsql set search_path='' as $$
begin
  perform 1 from public.academic_terms where id=any(p_terms) order by id for share nowait;
exception when lock_not_available then
  raise exception 'An academic term is changing. Retry the enrollment or class change.' using errcode='40001';
end;
$$;

create or replace function public.guard_single_current_class()
returns trigger language plpgsql security definer set search_path='' as $$
declare
  prior_section bigint := null;
  target_term bigint;
begin
  if tg_op='UPDATE' then
    if old.student_id=new.student_id and old.section_id=new.section_id and tg_table_name='section_students' then
      return new;
    end if;
    if tg_table_name='section_students' and old.student_id=new.student_id then
      prior_section:=old.section_id;
    end if;
  end if;

  -- Match the academic workflow's section-then-profile lock order. The
  -- student lock serializes approvals from different sections.
  select term_id into target_term from public.sections where id=new.section_id for share;
  if target_term is not null then perform public.lock_current_class_terms(array[target_term]); end if;
  if public.academic_section_state(new.section_id) not in ('active','grace') then return new; end if;
  if current_setting('transaction_isolation')='repeatable read' then
    raise exception 'Retry this enrollment change in a read committed transaction.' using errcode='40001';
  end if;
  perform 1 from public.profiles where id=new.student_id for update;
  if exists(
    select 1 from public.section_students m
    where m.student_id=new.student_id
      and m.section_id is distinct from prior_section
      and (tg_table_name='pending_student_requests' or m.section_id<>new.section_id)
      and public.academic_section_state(m.section_id) in ('active','grace')
  ) then
    raise exception 'This student already has a current class.' using errcode='23505';
  end if;
  return new;
end;
$$;

drop trigger if exists a0_single_current_membership on public.section_students;
create trigger a0_single_current_membership before insert or update of section_id,student_id on public.section_students
for each row execute function public.guard_single_current_class();
drop trigger if exists a0_single_current_request on public.pending_student_requests;
create trigger a0_single_current_request before insert or update of status,section_id,student_id on public.pending_student_requests
for each row when (new.status='pending') execute function public.guard_single_current_class();

-- Moving or reopening a section, or extending a term, can make a historical
-- enrollment current again. Lock the affected students before checking overlaps.
create or replace function public.guard_current_class_reopening()
returns trigger language plpgsql security definer set search_path='' as $$
declare affected bigint[];
begin
  if tg_table_name='sections' then
    perform public.lock_current_class_terms(array[old.term_id,new.term_id]);
    if not new.active or new.archived_at is not null
      or exists(select 1 from public.academic_terms t where t.id=new.term_id and t.ends_at+interval '168 hours'<=now()) then
      return new;
    end if;
    affected:=array[new.id];
  else
    if new.ends_at<=old.ends_at or new.ends_at+interval '168 hours'<=now() then return new; end if;
    select array_agg(id) into affected from public.sections
    where term_id=old.id and active and archived_at is null;
  end if;
  if affected is null then return new; end if;
  if current_setting('transaction_isolation')='repeatable read' then
    raise exception 'Retry this class change in a read committed transaction.' using errcode='40001';
  end if;
  perform 1 from public.profiles p where p.id in (
    select m.student_id from public.section_students m where m.section_id=any(affected)
  ) order by p.id for update;
  if exists (
    select 1 from public.section_students opening
    join public.section_students other on other.student_id=opening.student_id and other.section_id<>opening.section_id
    where opening.section_id=any(affected) and (
      other.section_id=any(affected) or public.academic_section_state(other.section_id) in ('active','grace')
    )
  ) then
    raise exception 'Reopening this class would give a student two current classes.' using errcode='23505';
  end if;
  return new;
end;
$$;

drop trigger if exists aa_single_current_section_reopening on public.sections;
create trigger aa_single_current_section_reopening before update of active,archived_at,term_id on public.sections
for each row when (old.active is distinct from new.active or old.archived_at is distinct from new.archived_at
  or old.term_id is distinct from new.term_id) execute function public.guard_current_class_reopening();
drop trigger if exists aa_single_current_term_reopening on public.academic_terms;
create trigger aa_single_current_term_reopening before update of ends_at on public.academic_terms
for each row execute function public.guard_current_class_reopening();

revoke all on function public.lock_current_class_terms(bigint[]), public.guard_single_current_class(), public.guard_current_class_reopening()
from public, anon, authenticated, service_role;
commit;
