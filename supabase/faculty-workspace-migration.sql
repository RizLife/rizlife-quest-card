-- Phase 2. Apply after collaborative-review-migration.sql in staging first.
-- No guessed terms, permission expansion, data deletion, or public RPC access.
begin;
alter table public.profiles add column if not exists professional_title text;
alter table public.profiles add column if not exists title_verified_at timestamptz;
alter table public.profiles drop constraint if exists profiles_professional_title_length;
alter table public.profiles add constraint profiles_professional_title_length check (char_length(professional_title)<=40);

create or replace function public.format_faculty_name(p_name text,p_role text,p_title text,p_verified timestamptz)
returns text language sql immutable parallel safe as $$
  select case when p_role='teacher' and p_verified is not null and nullif(trim(p_title),'') is not null
    and lower(left(n,char_length(trim(p_title))+1))<>lower(trim(p_title)||' ')
    then trim(p_title)||' '||n else n end
    from (select regexp_replace(trim(p_name),'[[:space:]]+',' ','g') n) normalized;
$$;
revoke all on function public.format_faculty_name(text,text,text,timestamptz) from public,anon,authenticated;
grant execute on function public.format_faculty_name(text,text,text,timestamptz) to service_role;
create or replace function public.faculty_display_name(p_id uuid)
returns text language sql stable security definer set search_path='' as $$
  select public.format_faculty_name(name,role,professional_title,title_verified_at) from public.profiles where id=p_id;
$$;
revoke all on function public.faculty_display_name(uuid) from public,anon,authenticated;
grant execute on function public.faculty_display_name(uuid) to service_role;

-- Metadata only: evidence text, links, and storage paths never enter list queries.
create or replace view public.faculty_latest_attempts as
select distinct on (student_id,quest_id) id,student_id,quest_id,status,submitted_at,reviewed_at,reviewed_by,
  count(*) over(partition by student_id,quest_id)::int as attempt_number
from public.submissions order by student_id,quest_id,id desc;
create or replace view public.faculty_review_index as
select a.*,p.name student_name,p.student_number,q.title,q.quest_slot,q.active quest_active,
  s.id section_id,s.name section_name,s.academic_term,s.teacher_id,
  public.format_faculty_name(owner.name,owner.role,owner.professional_title,owner.title_verified_at) teacher_name,
  coalesce(e.reviewer_name,public.format_faculty_name(reviewer.name,reviewer.role,reviewer.professional_title,reviewer.title_verified_at)) reviewer_name,
  (a.reviewed_by is not null and a.reviewed_by<>s.teacher_id) cross_section
from public.faculty_latest_attempts a
join public.quests q on q.id=a.quest_id
join public.sections s on s.id=q.section_id and s.active
join public.profiles owner on owner.id=s.teacher_id
left join public.profiles reviewer on reviewer.id=a.reviewed_by
join public.section_students m on m.section_id=s.id and m.student_id=a.student_id
join public.profiles p on p.id=a.student_id and p.role='student' and p.active
left join public.review_events e on e.submission_id=a.id;
create or replace view public.faculty_enrollment_index as
select p.id,p.name,p.student_number,m.section_id,s.name section_name,s.teacher_id,s.academic_term,
  count(q.id)::int as "taskCount",
  count(a.id) filter(where a.status='verified')::int as verified,
  count(a.id) filter(where a.status='submitted')::int as submitted,
  count(a.id) filter(where a.status='rejected')::int as rejected,
  max(a.submitted_at) recent_at
from public.section_students m
join public.sections s on s.id=m.section_id and s.active
join public.profiles p on p.id=m.student_id and p.role='student' and p.active
left join public.quests q on q.section_id=s.id and q.active
left join public.faculty_latest_attempts a on a.student_id=p.id and a.quest_id=q.id
group by p.id,p.name,p.student_number,m.section_id,s.name,s.teacher_id,s.academic_term;
revoke all on public.faculty_latest_attempts,public.faculty_review_index,public.faculty_enrollment_index from public,anon,authenticated;
grant select on public.faculty_latest_attempts,public.faculty_review_index,public.faculty_enrollment_index to service_role;

-- Query starts at section quests, then uses the existing student/quest/latest index.
create index if not exists submissions_quest_latest_idx on public.submissions(quest_id,student_id,id desc);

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
  if p_section is not null and not exists(select 1 from public.sections s where s.id=p_section and s.active
    and (s.teacher_id=p_actor or exists(select 1 from public.section_reviewers r where r.section_id=s.id and r.teacher_id=p_actor))) then
    raise exception using errcode='42501',message='Review access denied.'; end if;
  select coalesce(array_agg(s.id),'{}'::bigint[]) into ids from public.sections s where s.active
    and (p_section is null or s.id=p_section) and (p_term is null or s.academic_term=p_term)
    and (s.teacher_id=p_actor or exists(select 1 from public.section_reviewers r where r.section_id=s.id and r.teacher_id=p_actor))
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
    'reviewRevision',coalesce((select max(e.id) from public.review_events e join public.sections s on s.id=e.section_id where s.active and
      (s.teacher_id=p_actor or exists(select 1 from public.section_reviewers r where r.section_id=s.id and r.teacher_id=p_actor))),0),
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
revoke all on function public.faculty_workspace(uuid,bigint,text,text,text,text,text,uuid,date,date,text,int) from public,anon,authenticated;
grant execute on function public.faculty_workspace(uuid,bigint,text,text,text,text,text,uuid,date,date,text,int) to service_role;
-- Enrich new decisions atomically; preserve existing historical display strings.
alter table public.review_events add column if not exists owner_name text;
alter table public.review_events add column if not exists attempt_number integer;
create or replace function public.enrich_review_event()
returns trigger language plpgsql security definer set search_path='' as $$
begin
  new.reviewer_name:=public.faculty_display_name(new.reviewer_id);
  new.owner_name:=public.faculty_display_name(new.owner_id);
  select count(*)::int into new.attempt_number from public.submissions where student_id=new.student_id and quest_id=new.quest_id and id<=new.submission_id;
  return new;
end;
$$;
revoke all on function public.enrich_review_event() from public,anon,authenticated;
drop trigger if exists review_events_enrich on public.review_events;
create trigger review_events_enrich before insert on public.review_events for each row execute function public.enrich_review_event();
commit;
