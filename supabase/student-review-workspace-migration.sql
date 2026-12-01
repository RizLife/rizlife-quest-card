-- Optional Phase 3 optimization. Apply after faculty-workspace-migration.sql.
-- Separate RPC: old app versions and rolling deployments continue to work.
begin;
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
  select coalesce(array_agg(s.id),'{}'::bigint[]) into ids from public.sections s where s.active
    and (s.teacher_id=p_actor or exists(select 1 from public.section_reviewers r where r.section_id=s.id and r.teacher_id=p_actor));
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
revoke all on function public.faculty_review_workspace(uuid,bigint,text,text,text,text,uuid,date,date,text,int,uuid,text,int) from public,anon,authenticated;
grant execute on function public.faculty_review_workspace(uuid,bigint,text,text,text,text,uuid,date,date,text,int,uuid,text,int) to service_role;
commit;
