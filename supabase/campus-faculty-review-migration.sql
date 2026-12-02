-- Apply after collaborative-review, faculty-workspace, and student-review-workspace migrations.
-- Active, administrator-provisioned faculty gain read/review access to active classes.
-- Class ownership and all records, including historical reviewer grants and audit events, are preserved.
begin;

create or replace function public.faculty_review_catalog(p_actor uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
  if not exists (select 1 from public.profiles where id=p_actor and role='teacher' and active) then
    raise exception using errcode='42501', message='Active faculty required.';
  end if;
  return (select coalesce(jsonb_agg(to_jsonb(s) order by s.id),'[]'::jsonb) from public.sections s where s.active);
end;
$$;
revoke all on function public.faculty_review_catalog(uuid) from public, anon, authenticated;
grant execute on function public.faculty_review_catalog(uuid) to service_role;

create or replace function public.can_review_section(target_section_id bigint)
returns boolean language sql stable security definer set search_path='' as $$
  select public.is_teacher() and exists (select 1 from public.sections s where s.id=target_section_id and s.active);
$$;
revoke all on function public.can_review_section(bigint) from public, anon;
grant execute on function public.can_review_section(bigint) to authenticated;

create or replace function public.faculty_workspace(
  p_actor uuid,p_section bigint default null,p_access text default 'all',p_term text default null,
  p_mode text default 'summary',p_search text default '',p_status text default 'all',p_owner uuid default null,
  p_from date default null,p_through date default null,p_sort text default 'oldest',p_page int default 1
) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare ids bigint[]; result jsonb; section_rows jsonb; summary jsonb; queue_rows jsonb; recent_rows jsonb;
begin
  if not exists(select 1 from public.profiles where id=p_actor and role='teacher' and active) then
    raise exception using errcode='42501',message='Active faculty required.'; end if;
  if p_access not in ('all','owned','shared') or p_mode not in ('summary','sections','reviews','students')
    or p_page<1 or p_page>100000 or char_length(coalesce(p_search,''))>200
    or (p_from is not null and p_through is not null and p_from>p_through) then
    raise exception using errcode='22023',message='Invalid workspace filters.'; end if;
  if p_section is not null and not exists(select 1 from public.sections s where s.id=p_section and s.active) then
    raise exception using errcode='42501',message='Review access denied.'; end if;
  select coalesce(array_agg(s.id),'{}'::bigint[]) into ids from public.sections s where s.active
    and (p_section is null or s.id=p_section) and (p_term is null or s.academic_term=p_term)
    and (p_access='all' or (p_access='owned' and s.teacher_id=p_actor) or (p_access='shared' and s.teacher_id<>p_actor));

  if p_mode='reviews' then
    if p_status not in ('all','pending','returned','verified') or p_sort not in ('oldest','newest') then
      raise exception using errcode='22023',message='Invalid review filters.'; end if;
    with filtered as materialized (
      select r.* from public.faculty_review_index r where r.section_id=any(ids)
      and (p_owner is null or r.teacher_id=p_owner)
      and (p_from is null or r.submitted_at>=p_from::timestamp at time zone 'Asia/Manila')
      and (p_through is null or r.submitted_at<(p_through+1)::timestamp at time zone 'Asia/Manila')
      and (coalesce(p_search,'')='' or strpos(lower(concat_ws(' ',r.student_name,r.student_number,r.section_name,r.title,'quest '||r.quest_slot,lpad(r.quest_slot::text,2,'0'),r.teacher_name)),lower(p_search))>0)
    ), matching as (
      select * from filtered where p_status='all' or status=case p_status when 'pending' then 'submitted' when 'returned' then 'rejected' else 'verified' end
    ), page_rows as (
      select * from matching order by case when p_sort='oldest' then submitted_at end asc,case when p_sort='newest' then submitted_at end desc,id
      limit 20 offset (p_page-1)*20
    ) select jsonb_build_object('items',coalesce((select jsonb_agg(to_jsonb(r)) from page_rows r),'[]'::jsonb),
      'total',(select count(*) from matching),'page',p_page,'pageSize',20,
      'counts',(select jsonb_build_object('all',count(*),'pending',count(*) filter(where status='submitted'),'returned',count(*) filter(where status='rejected'),'verified',count(*) filter(where status='verified')) from filtered)) into result;
    return result;
  end if;

  if p_mode='students' then
    if p_status not in ('all','revision','review','complete') or p_sort not in ('name','progress','recent') then
      raise exception using errcode='22023',message='Invalid directory filters.'; end if;
    with filtered as materialized (
      select d.*,d.teacher_id=p_actor owned,
        case when d.teacher_id=p_actor then coalesce(u.email,'') else '' end email,
        u.email_confirmed_at is null as "invitationPending"
      from public.faculty_enrollment_index d left join auth.users u on u.id=d.id
      where d.section_id=any(ids)
      and (p_status='all' or (p_status='revision' and d.rejected>0) or (p_status='review' and d.submitted>0)
        or (p_status='complete' and d."taskCount">0 and d.verified=d."taskCount"))
      and (coalesce(p_search,'')='' or strpos(lower(concat_ws(' ',d.name,d.student_number,d.section_name,case when d.teacher_id=p_actor then u.email else '' end)),lower(p_search))>0)
    ), page_rows as (
      select * from filtered order by case when p_sort='progress' then verified::numeric/nullif("taskCount",0) end desc nulls last,
        case when p_sort='recent' then recent_at end desc nulls last,name,id,section_id limit 25 offset (p_page-1)*25
    ) select jsonb_build_object('items',coalesce((select jsonb_agg(to_jsonb(r)) from page_rows r),'[]'::jsonb),
      'total',(select count(*) from filtered),'page',p_page,'pageSize',25) into result;
    return result;
  end if;

  with enrollment_stats as (
    select section_id,count(*) student_count,sum(verified) verified,sum("taskCount") possible from public.faculty_enrollment_index
    where section_id=any(ids) group by section_id
  ), quest_stats as (
    select section_id,count(*) task_count from public.quests where section_id=any(ids) and active group by section_id
  ), review_stats as (
    select section_id,count(*) filter(where status='submitted') pending from public.faculty_review_index where section_id=any(ids) group by section_id
  ) select coalesce(jsonb_agg(jsonb_build_object('id',s.id,'name',s.name,'academic_term',s.academic_term,
    'teacher_id',s.teacher_id,'teacher_name',public.faculty_display_name(s.teacher_id),'owned',s.teacher_id=p_actor,
    'studentCount',coalesce(e.student_count,0),'taskCount',coalesce(q.task_count,0),'pendingReviews',coalesce(r.pending,0),
    'verifiedProgress',case when e.possible>0 then round(100.0*e.verified/e.possible) else null end) order by s.name,s.id),'[]'::jsonb)
    into section_rows from public.sections s left join enrollment_stats e on e.section_id=s.id
    left join quest_stats q on q.section_id=s.id left join review_stats r on r.section_id=s.id where s.id=any(ids);
  if p_mode='sections' then return jsonb_build_object('sections',section_rows); end if;

  with per_student as (select id,sum("taskCount") assigned,sum(verified) verified from public.faculty_enrollment_index where section_id=any(ids) group by id),
  totals as (select count(*) total,count(*) filter(where assigned>0 and assigned=verified) completed,
    coalesce(sum(assigned),0) possible,coalesce(sum(verified),0) verified from per_student),
  review_counts as (select count(*) filter(where status='submitted') pending,count(*) filter(where status='rejected') returned,
    count(*) filter(where status='verified') approved from public.faculty_review_index where section_id=any(ids))
  select to_jsonb(t)||to_jsonb(r)||jsonb_build_object('percent',case when t.possible>0 then round(t.verified*100.0/t.possible) else null end,
    'activeSections',cardinality(ids)) into summary from totals t cross join review_counts r;
  select coalesce(jsonb_agg(to_jsonb(r)),'[]'::jsonb) into queue_rows from
    (select * from public.faculty_review_index where section_id=any(ids) and status='submitted' order by submitted_at,id limit 5) r;
  select coalesce(jsonb_agg(to_jsonb(r)),'[]'::jsonb) into recent_rows from
    (select * from public.faculty_review_index where section_id=any(ids) and reviewed_at is not null order by reviewed_at desc,id desc limit 8) r;
  select jsonb_build_object('serverPaged',true,'summary',summary,'sections',section_rows,
    'section',case when p_section is not null then (select jsonb_build_object('id',id,'name',name) from public.sections where id=p_section)
      else jsonb_build_object('id','all','name',case p_access when 'owned' then 'My sections' when 'shared' then 'Other authorized sections' else 'All authorized sections' end) end,
    'students','[]'::jsonb,'reviews',queue_rows||recent_rows,'queue',queue_rows,'recent',recent_rows,
    'taskCount',(select count(*) from public.quests where section_id=any(ids) and active),
    'reviewRevision',coalesce((select max(e.id) from public.review_events e join public.sections s on s.id=e.section_id where s.active),0),
    'activity',coalesce((select jsonb_agg(to_jsonb(a)) from (
      select r.*,r.status kind,coalesce(r.reviewed_at,r.submitted_at) occurred_at from public.faculty_review_index r where section_id=any(ids)
      order by coalesce(r.reviewed_at,r.submitted_at) desc,id desc limit 8) a),'[]'::jsonb),
    'notifications',coalesce((select jsonb_agg(to_jsonb(n)) from (select * from public.faculty_review_index where section_id=any(ids) and teacher_id=p_actor order by submitted_at desc,id desc limit 50)n),'[]'::jsonb),
    'notificationReadIds',coalesce((select raw_app_meta_data->'rizlife_notification_reads' from auth.users where id=p_actor),'[]'::jsonb),
    'reviewNotifications',coalesce((select jsonb_agg(to_jsonb(n)) from (select f.id,f.read_at,f.created_at,to_jsonb(e) event from public.faculty_notifications f
      join public.review_events e on e.id=f.event_id where f.recipient_id=p_actor and e.section_id=any(ids) order by f.id desc limit 50)n),'[]'::jsonb),
    'pendingRequests',coalesce((select jsonb_agg(to_jsonb(n)) from (select r.* from public.pending_student_requests r join public.sections s on s.id=r.section_id
      where r.section_id=any(ids) and s.teacher_id=p_actor and r.status='pending' order by r.created_at,r.id limit 100)n),'[]'::jsonb)) into result;
  return result;
end;
$$;

create or replace function public.faculty_review_workspace(
  p_actor uuid,p_section bigint default null,p_access text default 'all',p_term text default null,
  p_search text default '',p_status text default 'all',p_owner uuid default null,
  p_from date default null,p_through date default null,p_sort text default 'oldest',p_page int default 1,
  p_faculty_id uuid default null,p_view text default 'submissions',p_page_size int default 20
) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare ids bigint[]; result jsonb;
begin
  if not exists(select 1 from public.profiles where id=p_actor and role='teacher' and active) then
    raise exception using errcode='42501',message='Active faculty required.'; end if;
  if p_access not in ('all','owned','shared') or p_view not in ('students','submissions')
    or p_status not in ('all','pending','returned','verified') or p_sort not in ('oldest','newest')
    or p_page_size not in (20,50,100) or p_page<1 or p_page>100000 or char_length(coalesce(p_search,''))>200
    or (p_from is not null and p_through is not null and p_from>p_through)
    or (p_faculty_id is not null and p_access<>'shared') then
    raise exception using errcode='22023',message='Invalid review filters.'; end if;
  select coalesce(array_agg(s.id),'{}'::bigint[]) into ids from public.sections s where s.active;
  if p_section is not null and not p_section=any(ids) then
    raise exception using errcode='42501',message='Review access denied.'; end if;
  if p_faculty_id is not null and not exists(select 1 from public.sections where id=any(ids) and teacher_id=p_faculty_id and teacher_id<>p_actor) then
    raise exception using errcode='42501',message='Faculty review access denied.'; end if;
  if p_section is not null and p_faculty_id is not null and not exists(select 1 from public.sections where id=p_section and teacher_id=p_faculty_id) then
    raise exception using errcode='22023',message='Section does not belong to selected faculty.'; end if;
  select coalesce(array_agg(s.id),'{}'::bigint[]) into ids from public.sections s where s.id=any(ids)
    and (p_section is null or s.id=p_section) and (p_term is null or s.academic_term=p_term)
    and (p_faculty_id is null or s.teacher_id=p_faculty_id) and (p_owner is null or s.teacher_id=p_owner)
    and (p_access='all' or (p_access='owned' and s.teacher_id=p_actor) or (p_access='shared' and s.teacher_id<>p_actor));

  with filtered as materialized (
    select r.* from public.faculty_review_index r
    left join auth.users u on u.id=r.student_id and strpos(coalesce(p_search,''),'@')>0
    where r.section_id=any(ids)
    and (p_from is null or r.submitted_at>=p_from::timestamp at time zone 'Asia/Manila')
    and (p_through is null or r.submitted_at<(p_through+1)::timestamp at time zone 'Asia/Manila')
    and (coalesce(p_search,'')='' or strpos(lower(concat_ws(' ',r.student_name,r.student_number,r.section_name,r.title,'quest '||r.quest_slot,lpad(r.quest_slot::text,2,'0'),r.teacher_name,u.email)),lower(p_search))>0)
  ), groups as (
    select student_id id,max(student_name) name,max(student_number) student_number,
      jsonb_agg(distinct jsonb_build_object('id',section_id,'name',section_name,'teacher_id',teacher_id,'teacher_name',teacher_name,'academic_term',academic_term)) contexts,
      count(*) filter(where status='submitted') pending,count(*) filter(where status='verified') verified,
      count(*) filter(where status='rejected') returned,min(submitted_at) first_at,max(coalesce(reviewed_at,submitted_at)) last_activity
    from filtered group by student_id
  ), matching_students as (
    select * from groups where p_status='all' or (p_status='pending' and pending>0) or (p_status='verified' and verified>0) or (p_status='returned' and returned>0)
  ), matching_submissions as (
    select * from filtered where p_status='all' or status=case p_status when 'pending' then 'submitted' when 'returned' then 'rejected' else 'verified' end
  ), student_page as (
    select * from matching_students order by case when p_sort='oldest' then first_at end asc,
      case when p_sort='newest' then last_activity end desc,name,id limit p_page_size offset (p_page-1)*p_page_size
  ), submission_page as (
    select * from matching_submissions order by case when p_sort='oldest' then submitted_at end asc,
      case when p_sort='newest' then submitted_at end desc,id limit p_page_size offset (p_page-1)*p_page_size
  ) select jsonb_build_object(
    'items',case when p_view='students' then coalesce((select jsonb_agg(to_jsonb(s)) from student_page s),'[]'::jsonb)
      else coalesce((select jsonb_agg(to_jsonb(s)) from submission_page s),'[]'::jsonb) end,
    'total',case when p_view='students' then (select count(*) from matching_students) else (select count(*) from matching_submissions) end,
    'page',p_page,'pageSize',p_page_size,'recordType',p_view,
    'counts',(select jsonb_build_object('all',count(*),'pending',count(*) filter(where status='submitted'),'returned',count(*) filter(where status='rejected'),'verified',count(*) filter(where status='verified')) from filtered),
    'studentCounts',(select jsonb_build_object('all',count(*),'pending',count(*) filter(where pending>0),'returned',count(*) filter(where returned>0),'verified',count(*) filter(where verified>0)) from groups)) into result;
  return result;
end;
$$;

create or replace function public.review_submission(p_actor uuid, p_submission bigint, p_section bigint, p_decision text, p_remarks text)
returns bigint language plpgsql security definer set search_path = '' as $$
declare work public.submissions; class public.sections; task public.quests; faculty public.profiles; event_id bigint;
begin
  if p_decision not in ('verified','rejected') or p_decision is null or char_length(coalesce(p_remarks,'')) > 2000 then
    raise exception using errcode = '22023', message = 'Invalid review decision or remarks.'; end if;
  select * into faculty from public.profiles where id = p_actor and role = 'teacher' and active for share;
  if not found then raise exception using errcode = '42501', message = 'Active faculty required.'; end if;
  select * into class from public.sections where id = p_section and active for share;
  if not found then raise exception using errcode = '42501', message = 'Class unavailable.'; end if;
  select * into work from public.submissions where id = p_submission;
  if not found then raise exception using errcode = 'P0002', message = 'Submission not found.'; end if;
  perform pg_advisory_xact_lock(hashtextextended(work.student_id::text || ':' || work.quest_id::text, 0));
  select * into work from public.submissions where id = p_submission for update;
  select * into task from public.quests where id = work.quest_id and section_id = class.id for share;
  if not found then raise exception using errcode = '42501', message = 'Submission outside this class.'; end if;
  perform 1 from public.section_students where section_id = class.id and student_id = work.student_id for share;
  if not found then raise exception using errcode = '42501', message = 'Student no longer enrolled.'; end if;
  perform 1 from public.profiles where id = work.student_id and role = 'student' and active for share;
  if not found then raise exception using errcode = '42501', message = 'Student account unavailable.'; end if;
  if work.status <> 'submitted' or exists (select 1 from public.submissions where student_id = work.student_id and quest_id = work.quest_id and id > work.id) then
    raise exception using errcode = '40001', message = 'Submission already reviewed or superseded.'; end if;
  update public.submissions set status = p_decision, feedback = coalesce(nullif(trim(p_remarks),''),
    case when p_decision = 'verified' then 'Requirement verified.' else 'Please review the task requirements and submit a revision.' end),
    reviewed_by = p_actor, reviewed_at = now() where id = work.id;
  insert into public.review_events(submission_id, section_id, student_id, quest_id, reviewer_id, owner_id,
    reviewer_name, student_name, section_name, quest_title, decision, remarks)
  select work.id, class.id, work.student_id, work.quest_id, p_actor, class.teacher_id,
    faculty.name, student.name, class.name, task.title, p_decision, s.feedback
    from public.submissions s join public.profiles student on student.id = s.student_id where s.id = work.id
    returning id into event_id;
  if class.teacher_id <> p_actor then
    insert into public.faculty_notifications(recipient_id, event_id) values (class.teacher_id, event_id);
  end if;
  return event_id;
end;
$$;

-- Keep actor-parameterized calls exclusively on the trusted server.
revoke all on function public.faculty_workspace(uuid,bigint,text,text,text,text,text,uuid,date,date,text,int) from public, anon, authenticated;
grant execute on function public.faculty_workspace(uuid,bigint,text,text,text,text,text,uuid,date,date,text,int) to service_role;
revoke all on function public.faculty_review_workspace(uuid,bigint,text,text,text,text,uuid,date,date,text,int,uuid,text,int) from public, anon, authenticated;
grant execute on function public.faculty_review_workspace(uuid,bigint,text,text,text,text,uuid,date,date,text,int,uuid,text,int) to service_role;
revoke all on function public.review_submission(uuid,bigint,bigint,text,text) from public, anon, authenticated;
grant execute on function public.review_submission(uuid,bigint,bigint,text,text) to service_role;

create or replace function public.delete_owned_class(p_actor uuid,p_section bigint)
returns jsonb language plpgsql security definer set search_path='' as $$
declare evidence_paths jsonb;
begin
  perform 1 from public.profiles where id=p_actor and role='teacher' and active for share;
  if not found then raise exception using errcode='42501',message='Active faculty required.'; end if;
  perform 1 from public.sections where id=p_section and teacher_id=p_actor and active for update;
  if not found then raise exception using errcode='P0002',message='Class not found.'; end if;
  if exists(select 1 from public.pending_student_requests where section_id=p_section and status='pending') then
    raise exception using errcode='55000',message='Resolve pending registrations before deleting this class.';
  end if;
  select coalesce(jsonb_agg(distinct sub.evidence),'[]'::jsonb) into evidence_paths
    from public.submissions sub join public.quests q on q.id=sub.quest_id
    where q.section_id=p_section and sub.evidence_type='image'
    and sub.evidence ~ ('^'||sub.student_id||'/'||sub.quest_id||'/[0-9a-f-]{36}[.](jpg|png|webp)$');
  delete from public.sections where id=p_section and teacher_id=p_actor;
  return evidence_paths;
end;
$$;
revoke all on function public.delete_owned_class(uuid,bigint) from public, anon, authenticated;
grant execute on function public.delete_owned_class(uuid,bigint) to service_role;

create or replace function public.replace_owned_class_code(p_actor uuid,p_section bigint,p_code text,p_hash text)
returns void language plpgsql security definer set search_path='' as $$
begin
  perform 1 from public.profiles where id=p_actor and role='teacher' and active for share;
  if not found then raise exception using errcode='42501',message='Active faculty required.'; end if;
  perform 1 from public.sections where id=p_section and teacher_id=p_actor and active for update;
  if not found then raise exception using errcode='P0002',message='Class not found.'; end if;
  update public.section_join_codes set revoked_at=now() where section_id=p_section and revoked_at is null;
  insert into public.section_join_codes(section_id,code,code_hash,created_by,expires_at)
  values(p_section,p_code,p_hash,p_actor,'9999-12-31T23:59:59.999Z');
end;
$$;
revoke all on function public.replace_owned_class_code(uuid,bigint,text,text) from public, anon, authenticated;
grant execute on function public.replace_owned_class_code(uuid,bigint,text,text) to service_role;
commit;
