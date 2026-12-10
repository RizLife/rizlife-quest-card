-- Apply after student-section-transfer-migration.sql. Existing transfers remain intact.
-- Different assignments retain original submissions; explicit prior credit follows enrollment.
begin;
set local lock_timeout='5s';
create table if not exists public.student_section_transfer_credit (
  student_id uuid primary key, section_id bigint not null, points integer not null check(points>=0),
  completed_at timestamptz, transfer_id bigint not null references public.student_section_transfers(id)
);
alter table public.student_section_transfer_credit enable row level security;
revoke all on public.student_section_transfer_credit from public,anon,authenticated,service_role;
create or replace function public.scholar_scored_completion(p_sections bigint[],p_student uuid default null)
returns table(section_id bigint, student_id uuid, student_name text, student_number text, verified integer, assigned integer, completed_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select e.section_id, p.id, p.name, p.student_number,
    count(*) filter(where a.status='verified')::int+coalesce(credit.points,0),count(q.id)::int+coalesce(credit.points,0),
    greatest(max(a.submitted_at) filter(where a.status='verified'),credit.completed_at)
  from public.section_students e join public.profiles p on p.id=e.student_id and p.active and p.role='student'
  left join public.student_section_transfer_credit credit on credit.student_id=p.id and credit.section_id=e.section_id
  left join public.quests q on q.section_id=e.section_id and q.active and not coalesce(q.draft,false)
  left join lateral (
    select s.status,s.submitted_at from public.submissions s where s.student_id=e.student_id and s.quest_id=q.id
    order by s.id desc limit 1
  ) a on true
  where e.section_id=any(p_sections) and (p_student is null or e.student_id=p_student)
  group by e.section_id,p.id,credit.points,credit.completed_at
$$;


drop function if exists public.student_section_transfer(uuid,bigint,bigint,uuid,uuid,text);
create or replace function public.student_transfer_target_reason(p_actor uuid,p_student uuid,p_source bigint,p_target bigint)
returns text language plpgsql stable set search_path='' as $$
declare source public.sections%rowtype; target public.sections%rowtype;
begin
  select * into source from public.sections where id=p_source;
  select * into target from public.sections where id=p_target;
  if source.id is null or target.id is null or source.teacher_id<>p_actor or target.teacher_id<>p_actor then
    return 'You must own both sections to transfer enrollment.';
  end if;
  if p_source=p_target then return 'Choose a different section.'; end if;
  if public.academic_section_state(p_source) not in ('active','grace')
    or public.academic_section_state(p_target) not in ('active','grace') then
    return 'Both sections must be open for enrollment changes.';
  end if;
  if source.term_id is distinct from target.term_id or
    (source.term_id is null and lower(btrim(coalesce(source.academic_term,'')))<>lower(btrim(coalesce(target.academic_term,'')))) then
    return 'Choose a section in the same academic term.';
  end if;
  if exists(select 1 from public.academic_holds h where h.section_id in (p_source,p_target)
    and h.released_at is null and (h.student_id is null or h.student_id=p_student)) then
    return 'An academic hold must be resolved before this transfer.';
  end if;
  if exists(select 1 from public.section_students where section_id=p_target and student_id=p_student) then
    return 'This student is already enrolled in that section.';
  end if;
  if exists(select 1 from public.submissions a join public.quests q on q.id=a.quest_id
    where a.student_id=p_student and q.section_id=p_target) then
    return 'The destination already has work for this student. Resolve the conflicting records before transferring.';
  end if;
  return null;
end $$;

create or replace function public.student_section_transfer_options(p_actor uuid,p_source bigint,p_student uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare source public.sections%rowtype; student public.profiles%rowtype;
begin
  if not exists(select 1 from public.profiles where id=p_actor and active and role='teacher') then
    raise exception 'Active faculty access is required.' using errcode='42501';
  end if;
  select * into source from public.sections where id=p_source and teacher_id=p_actor;
  if not found then raise exception 'Only the class owner can edit enrollment.' using errcode='42501'; end if;
  select * into student from public.profiles where id=p_student and role='student' and active and retired_at is null;
  if not found or not exists(select 1 from public.section_students where section_id=p_source and student_id=p_student) then
    raise exception 'This student is no longer enrolled in the selected section. Refresh the list.' using errcode='40001';
  end if;
  return jsonb_build_object('student',jsonb_build_object('id',student.id,'name',student.name),
    'current',jsonb_build_object('id',source.id,'name',source.name),
    'targets',coalesce((select jsonb_agg(jsonb_build_object('id',s.id,'name',s.name,'term',s.academic_term,
      'reason',public.student_transfer_target_reason(p_actor,p_student,p_source,s.id),
      'cardVersion',md5(public.student_transfer_quest_card(p_source)::text||public.student_transfer_quest_card(s.id)::text),
      'warning',case when public.student_transfer_quest_card(p_source)<>public.student_transfer_quest_card(s.id)
        then 'These sections have different quests. Existing submissions remain with their original quests. Earned points and completion times carry forward as prior credit; destination quests start separately and its rules apply to future work.' end) order by s.name,s.id)
      from public.sections s where s.id<>p_source and (s.teacher_id=p_actor or exists(
        select 1 from jsonb_array_elements(public.faculty_review_catalog(p_actor)) c where (c->>'id')::bigint=s.id))),'[]'::jsonb),
    'history',coalesce((select jsonb_agg(to_jsonb(h) order by h.id desc) from (
      select t.id,t.from_name,t.to_name,t.actor_name,t.created_at,t.reason
      from public.student_section_transfers t where t.student_id=p_student
        and exists(select 1 from public.sections s where s.teacher_id=p_actor and s.id in (t.from_section,t.to_section))
      order by t.id desc limit 10) h),'[]'::jsonb));
end $$;

create or replace function public.student_section_transfer(p_actor uuid,p_source bigint,p_target bigint,p_student uuid,p_key uuid,p_reason text default '',p_expected_card text default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  issue text; transfer public.student_section_transfers%rowtype;
  before_score record; after_score record; faculty_name text; matching boolean;
begin
  if p_key is null or p_source is null or p_target is null or p_student is null or p_source=p_target
    or length(coalesce(p_reason,''))>500 then raise exception 'Check the student, section and transfer reason.' using errcode='22023'; end if;
  -- Match the existing section -> term -> profile lock order. Section locks
  -- serialize this move with reviews, submissions, quest edits and enrollment.
  perform 1 from public.sections where id in (p_source,p_target) order by id for update;
  perform public.lock_current_class_terms(array(select term_id from public.sections where id in (p_source,p_target)));
  select name into faculty_name from public.profiles where id=p_actor and active and role='teacher' for share;
  if not found or (select count(*) from public.sections where id in (p_source,p_target) and teacher_id=p_actor)<>2 then
    raise exception 'You must be active faculty and own both sections to transfer enrollment.' using errcode='42501';
  end if;
  perform 1 from public.profiles where id=p_student and role='student' and active and retired_at is null for update;
  if not found then raise exception 'This student account is unavailable.' using errcode='42501'; end if;
  select * into transfer from public.student_section_transfers where actor=p_actor and request_key=p_key;
  if found then
    if transfer.student_id<>p_student or transfer.from_section<>p_source or transfer.to_section<>p_target
      or transfer.reason<>coalesce(btrim(p_reason),'') then
      raise exception 'This request was already used for a different transfer. Reopen Edit section.' using errcode='40001';
    end if;
    if not exists(select 1 from public.section_students where section_id=p_target and student_id=p_student) then
      raise exception 'Enrollment has changed since this transfer. Refresh the student list.' using errcode='40001';
    end if;
    return jsonb_build_object('id',transfer.id,'sectionId',transfer.to_section,'sectionName',transfer.to_name,'replayed',true);
  end if;
  perform 1 from public.section_students where section_id=p_source and student_id=p_student for update;
  if not found then raise exception 'This student is no longer in the original section. Refresh the list.' using errcode='40001'; end if;
  issue:=public.student_transfer_target_reason(p_actor,p_student,p_source,p_target);
  if issue is not null then raise exception '%',issue using errcode='40001'; end if;
  perform 1 from public.quests where section_id in (p_source,p_target) order by id for share;
  perform 1 from public.submissions a where a.student_id=p_student and a.quest_id in
    (select id from public.quests where section_id in (p_source,p_target)) order by a.id for update;
  matching:=public.student_transfer_quest_card(p_source)=public.student_transfer_quest_card(p_target);
  if (p_expected_card is not null or not matching) and p_expected_card is distinct from
    md5(public.student_transfer_quest_card(p_source)::text||public.student_transfer_quest_card(p_target)::text) then
    raise exception 'Assignments changed or their effect was not acknowledged. Reopen Edit section and review the destination.' using errcode='40001';
  end if;
  select * into before_score from public.scholar_scored_completion(array[p_source],p_student);

  insert into public.student_section_transfers(actor,actor_name,student_id,from_section,from_name,to_section,to_name,request_key,reason)
    select p_actor,faculty_name,p_student,p_source,s.name,p_target,t.name,p_key,coalesce(btrim(p_reason),'')
    from public.sections s cross join public.sections t where s.id=p_source and t.id=p_target returning * into transfer;
  if matching then
  insert into public.student_section_transfer_work(transfer_id,submission_id,from_quest,to_quest)
    select transfer.id,a.id,q.id,t.id from public.submissions a join public.quests q on q.id=a.quest_id
    join public.quests t on t.section_id=p_target and t.quest_slot=q.quest_slot
    where a.student_id=p_student and q.section_id=p_source;
  if (select count(*) from public.student_section_transfer_work where transfer_id=transfer.id)<>
    (select count(*) from public.submissions a join public.quests q on q.id=a.quest_id where a.student_id=p_student and q.section_id=p_source) then
    raise exception 'Every existing attempt must have a matching destination quest. No changes were saved.' using errcode='40001';
  end if;
  end if;
  -- One membership update keeps enrolled_at and invokes the single-current-class
  -- guard; the destination primary key prevents duplicate membership.
  update public.section_students set section_id=p_target where section_id=p_source and student_id=p_student;
  update public.submissions a set quest_id=w.to_quest from public.student_section_transfer_work w
    where w.transfer_id=transfer.id and w.submission_id=a.id;
  if matching then
    update public.student_section_transfer_credit set section_id=p_target where student_id=p_student and section_id=p_source;
  else
    insert into public.student_section_transfer_credit(student_id,section_id,points,completed_at,transfer_id)
      values(p_student,p_target,before_score.verified,before_score.completed_at,transfer.id)
      on conflict(student_id) do update set section_id=excluded.section_id,points=excluded.points,
        completed_at=excluded.completed_at,transfer_id=excluded.transfer_id;
  end if;
  select * into after_score from public.scholar_scored_completion(array[p_target],p_student);
  if (before_score.verified,before_score.completed_at)
    is distinct from (after_score.verified,after_score.completed_at) then
    raise exception 'The transfer could not preserve progress. No changes were saved.' using errcode='40001';
  end if;
  -- Keep historic request/review/certificate records in their original section.
  -- Close only pending requests that would otherwise offer a duplicate approval.
  update public.pending_student_requests set status='rejected',reviewed_by=p_actor,reviewed_at=now(),updated_at=now()
    where student_id=p_student and section_id in (p_source,p_target) and status='pending';
  insert into public.enrollment_audit(section_id,section_name,actor,student_id,action,detail)
    values(p_target,transfer.to_name,p_actor,p_student,'section_transferred',jsonb_build_object(
      'transferId',transfer.id,'fromSection',p_source,'fromName',transfer.from_name,'toSection',p_target,
      'toName',transfer.to_name,'actorName',faculty_name,'reason',transfer.reason,'matchingQuests',matching,
      'preservedPoints',before_score.verified,'preservedCompletionTime',before_score.completed_at));
  return jsonb_build_object('id',transfer.id,'sectionId',p_target,'sectionName',transfer.to_name,'replayed',false);
end $$;


revoke all on function public.student_section_transfer(uuid,bigint,bigint,uuid,uuid,text,text) from public,anon,authenticated;
grant execute on function public.student_section_transfer(uuid,bigint,bigint,uuid,uuid,text,text) to service_role;
notify pgrst,'reload schema';
commit;

