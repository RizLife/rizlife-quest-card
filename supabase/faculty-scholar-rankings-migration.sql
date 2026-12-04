-- Apply after scholar-leaderboard-migration.sql.
begin;

create or replace function public.faculty_scholar_rankings(p_actor uuid,p_scope text,p_section bigint,p_page int)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  section_ids bigint[];
  result jsonb;
begin
  if not exists (select 1 from public.profiles where id=p_actor and active and role='teacher') then
    raise exception using errcode='42501',message='Leaderboard access denied';
  end if;
  if p_scope is null or p_scope not in ('owned','shared','overall')
    or (p_scope='overall' and p_section is not null) or (p_scope<>'overall' and p_section is null)
    or p_page is null or p_page<1 then
    raise exception using errcode='22023',message='Invalid leaderboard scope or page';
  end if;

  select coalesce(array_agg(a.section_id),'{}') into section_ids
  from public.scholar_allowed_sections(p_actor) a
  where (p_section is null or a.section_id=p_section)
    and (p_scope='overall' or a.owned=(p_scope='owned'));
  if p_section is not null and cardinality(section_ids)=0 then
    raise exception using errcode='42501',message='Leaderboard section unavailable';
  end if;

  with scored as (
    select c.*,c.verified::numeric/nullif(c.assigned,0) as score
    from public.scholar_completion(section_ids) c
  ), choices as (
    select c.*,row_number() over(partition by c.student_id order by c.score desc nulls last,c.verified desc,c.section_id) as choice
    from scored c
  ), standings as materialized (
    select c.student_id,c.student_name,c.section_id,c.verified,c.assigned,c.score,
      case when c.score is not null then rank() over(order by c.score desc nulls last) end as rank
    from choices c where c.choice=1
  ), safe_rows as materialized (
    select c.rank,c.student_name as name,s.name as section_name,c.verified,c.assigned,
      trunc(c.score*100,2) as completion,
      case when p_section is not null then c.student_id end as student_id,
      case when p_section is not null then c.section_id end as section_id,
      c.student_id as sort_id
    from standings c join public.sections s on s.id=c.section_id
  ), places as (
    select p.* from safe_rows p where p.rank<=3 and p.verified>0
  ) select jsonb_build_object(
    'section',(select jsonb_build_object('id',s.id,'name',s.name,'teacher_name',p.name)
      from public.sections s join public.profiles p on p.id=s.teacher_id where s.id=p_section),
    'total',(select count(*) from standings),
    'summary',jsonb_build_object('verified',(select coalesce(sum(verified),0) from standings),
      'completion',(select round(avg(score)*100,1) from standings)),
    'podium',case when (select count(*)=3 and count(distinct rank)=3 from places)
      then (select jsonb_agg(jsonb_strip_nulls(to_jsonb(r)-'sort_id') order by rank) from places r)
      else '[]'::jsonb end,
    'rows',coalesce((select jsonb_agg(to_jsonb(r)-case when p_section is null then array['sort_id','student_id','section_id'] else array['sort_id'] end
      order by r.rank nulls last,r.name,r.sort_id) from
      (select * from safe_rows order by rank nulls last,name,sort_id limit 20 offset (p_page::bigint-1)*20) r),'[]'::jsonb),
    'page',p_page,'pageSize',20
  ) into result;
  return result;
end;
$$;

revoke all on function public.faculty_scholar_rankings(uuid,text,bigint,int) from public,anon,authenticated;
grant execute on function public.faculty_scholar_rankings(uuid,text,bigint,int) to service_role;
commit;
