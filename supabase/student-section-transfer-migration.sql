-- Apply after single-current-class-migration.sql and scholar-ranking-completion-migration.sql.
-- Transfers only equivalent quest cards within one term. Submission identities,
-- evidence objects, review history, awards and timestamps are never recreated.
begin;
set local lock_timeout = '5s';

create table if not exists public.student_section_transfers (
  id bigint generated always as identity primary key,
  actor uuid not null, actor_name text not null, student_id uuid not null,
  from_section bigint not null, from_name text not null,
  to_section bigint not null, to_name text not null,
  request_key uuid not null, reason text not null default '',
  created_at timestamptz not null default now(),
  unique(actor,request_key)
);
create index if not exists student_section_transfers_student_idx on public.student_section_transfers(student_id,id desc);
create table if not exists public.student_section_transfer_work (
  transfer_id bigint not null references public.student_section_transfers(id),
  submission_id bigint not null, from_quest bigint not null, to_quest bigint not null,
  primary key(transfer_id,submission_id)
);
create index if not exists student_section_transfer_work_submission_idx on public.student_section_transfer_work(submission_id);
alter table public.student_section_transfers enable row level security;
alter table public.student_section_transfer_work enable row level security;
revoke all on public.student_section_transfers,public.student_section_transfer_work from public,anon,authenticated,service_role;

create or replace function public.student_transfer_quest_card(p_section bigint)
returns jsonb language sql stable set search_path='' as $$
  select coalesce(jsonb_agg(jsonb_build_array(q.quest_slot,q.title,q.description,q.requirement,
    q.evidence_policy,q.active,coalesce(q.draft,false)) order by q.quest_slot),'[]'::jsonb)
  from public.quests q where q.section_id=p_section
$$;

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
  if public.student_transfer_quest_card(p_source)<>public.student_transfer_quest_card(p_target) then
    return 'Quest slots, instructions, requirements and publication states must match to preserve work and points.';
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
      'reason',public.student_transfer_target_reason(p_actor,p_student,p_source,s.id)) order by s.name,s.id)
      from public.sections s where s.teacher_id=p_actor and s.active and s.id<>p_source),'[]'::jsonb),
    'history',coalesce((select jsonb_agg(to_jsonb(h) order by h.id desc) from (
      select t.id,t.from_name,t.to_name,t.actor_name,t.created_at,t.reason
      from public.student_section_transfers t where t.student_id=p_student
        and exists(select 1 from public.sections s where s.teacher_id=p_actor and s.id in (t.from_section,t.to_section))
      order by t.id desc limit 10) h),'[]'::jsonb));
end $$;

create or replace function public.student_section_transfer(p_actor uuid,p_source bigint,p_target bigint,p_student uuid,p_key uuid,p_reason text default '')
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  issue text; transfer public.student_section_transfers%rowtype;
  before_score record; after_score record; faculty_name text;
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
  select * into before_score from public.scholar_scored_completion(array[p_source],p_student);

  insert into public.student_section_transfers(actor,actor_name,student_id,from_section,from_name,to_section,to_name,request_key,reason)
    select p_actor,faculty_name,p_student,p_source,s.name,p_target,t.name,p_key,coalesce(btrim(p_reason),'')
    from public.sections s cross join public.sections t where s.id=p_source and t.id=p_target returning * into transfer;
  insert into public.student_section_transfer_work(transfer_id,submission_id,from_quest,to_quest)
    select transfer.id,a.id,q.id,t.id from public.submissions a join public.quests q on q.id=a.quest_id
    join public.quests t on t.section_id=p_target and t.quest_slot=q.quest_slot
    where a.student_id=p_student and q.section_id=p_source;
  if (select count(*) from public.student_section_transfer_work where transfer_id=transfer.id)<>
    (select count(*) from public.submissions a join public.quests q on q.id=a.quest_id where a.student_id=p_student and q.section_id=p_source) then
    raise exception 'Every existing attempt must have a matching destination quest. No changes were saved.' using errcode='40001';
  end if;
  -- One membership update keeps enrolled_at and invokes the single-current-class
  -- guard; the destination primary key prevents duplicate membership.
  update public.section_students set section_id=p_target where section_id=p_source and student_id=p_student;
  update public.submissions a set quest_id=w.to_quest from public.student_section_transfer_work w
    where w.transfer_id=transfer.id and w.submission_id=a.id;
  select * into after_score from public.scholar_scored_completion(array[p_target],p_student);
  if (before_score.verified,before_score.assigned,before_score.completed_at)
    is distinct from (after_score.verified,after_score.assigned,after_score.completed_at) then
    raise exception 'The transfer could not preserve progress. No changes were saved.' using errcode='40001';
  end if;
  -- Keep historic request/review/certificate records in their original section.
  -- Close only pending requests that would otherwise offer a duplicate approval.
  update public.pending_student_requests set status='rejected',reviewed_by=p_actor,reviewed_at=now(),updated_at=now()
    where student_id=p_student and section_id in (p_source,p_target) and status='pending';
  insert into public.enrollment_audit(section_id,section_name,actor,student_id,action,detail)
    values(p_target,transfer.to_name,p_actor,p_student,'section_transferred',jsonb_build_object(
      'transferId',transfer.id,'fromSection',p_source,'fromName',transfer.from_name,'toSection',p_target,
      'toName',transfer.to_name,'actorName',faculty_name,'reason',transfer.reason));
  return jsonb_build_object('id',transfer.id,'sectionId',p_target,'sectionName',transfer.to_name,'replayed',false);
end $$;

-- A retained image can be reused after a transfer only through an actually
-- transferred submission now belonging to this student and destination quest.
create or replace function public.student_transfer_evidence(p_student uuid,p_quest bigint,p_path text)
returns boolean language sql stable security definer set search_path='' as $$
  select exists(select 1 from public.submissions a
    join public.student_section_transfer_work w on w.submission_id=a.id
    where a.student_id=p_student and a.quest_id=p_quest and a.evidence_type='image'
      and a.evidence=p_path and a.evidence_removed_at is null)
$$;

create or replace function public.guard_submission_evidence()
returns trigger language plpgsql security definer set search_path='' as $$
declare policy jsonb; expected_prefix text; owned_path boolean;
begin
 select q.evidence_policy into policy from public.quests q where q.id=new.quest_id;
 if new.evidence_type='image' then
   expected_prefix:=new.student_id::text||'/'||new.quest_id::text||'/';
   owned_path:=left(new.evidence,char_length(expected_prefix))=expected_prefix
     and substring(new.evidence from char_length(expected_prefix)+1)~ '^[a-zA-Z0-9_-]+[.](jpg|png|webp)$';
   if (not owned_path and not public.student_transfer_evidence(new.student_id,new.quest_id,new.evidence))
     or not exists(select 1 from storage.objects o where o.bucket_id='submission-evidence' and o.name=new.evidence)
   then raise exception 'An authorized uploaded image is required.' using errcode='42501'; end if;
 end if;
 if (new.evidence_type='link' and new.evidence !~* '^https?://[^[:space:]]+$')
   or (new.proof_link is not null and new.proof_link !~* '^https?://[^[:space:]]+$') then
   raise exception 'Use a valid HTTP or HTTPS evidence link.' using errcode='22023'; end if;
 if policy is not null then
   if not (policy->'types' @> jsonb_build_array(new.evidence_type))
     or (new.proof_link is not null and not(policy->'types' @> '["link"]'::jsonb))
     or (policy->>'mode'='both' and (new.evidence_type<>'image' or nullif(btrim(new.proof_link),'') is null))
   then raise exception 'Provide the configured evidence types.' using errcode='22023'; end if;
 end if;
 return new;
end $$;

revoke all on function public.student_transfer_quest_card(bigint),
  public.student_transfer_target_reason(uuid,uuid,bigint,bigint),
  public.student_section_transfer_options(uuid,bigint,uuid),
  public.student_section_transfer(uuid,bigint,bigint,uuid,uuid,text),
  public.student_transfer_evidence(uuid,bigint,text),public.guard_submission_evidence()
  from public,anon,authenticated,service_role;
grant execute on function public.student_section_transfer_options(uuid,bigint,uuid),
  public.student_section_transfer(uuid,bigint,bigint,uuid,uuid,text),
  public.student_transfer_evidence(uuid,bigint,text) to service_role;
notify pgrst,'reload schema';
commit;
