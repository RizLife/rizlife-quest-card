-- Apply after scholar-leaderboard-migration.sql and faculty-scholar-rankings-migration.sql.
-- One point per latest verified published quest. Completion is the latest
-- recorded submitted_at among those qualifying attempts, not review latency.
-- Keep scholar_completion's signature unchanged for rewards and lifecycle callers.
begin;

create or replace function public.scholar_scored_completion(p_sections bigint[],p_student uuid default null)
returns table(section_id bigint, student_id uuid, student_name text, student_number text, verified integer, assigned integer, completed_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select e.section_id, p.id, p.name, p.student_number,
    count(*) filter(where a.status='verified')::int,count(q.id)::int,
    max(a.submitted_at) filter(where a.status='verified')
  from public.section_students e join public.profiles p on p.id=e.student_id and p.active and p.role='student'
  left join public.quests q on q.section_id=e.section_id and q.active and not coalesce(q.draft,false)
  left join lateral (
    select s.status,s.submitted_at from public.submissions s where s.student_id=e.student_id and s.quest_id=q.id
    order by s.id desc limit 1
  ) a on true
  where e.section_id=any(p_sections) and (p_student is null or e.student_id=p_student)
  group by e.section_id,p.id
$$;

create or replace function public.scholar_leaderboard(p_actor uuid,p_scope text,p_section bigint,p_page int,p_search text)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  actor_role text;
  anchor public.sections%rowtype;
  anchor_owned boolean;
  anchor_signature text;
  reveal_identity boolean;
  show_ranking boolean := true;
  hidden_reason text;
  section_ids bigint[];
  allowed_ids bigint[];
  candidate_ids bigint[];
  excluded int := 0;
  result jsonb;
begin
  select p.role into actor_role from public.profiles p where p.id=p_actor and p.active;
  if actor_role is null or p_scope is null or (actor_role='student' and p_scope not in ('section','overall'))
    or (actor_role='teacher' and p_scope not in ('owned','shared','combined','overall','catalog')) then
    raise exception using errcode='42501',message='Leaderboard access denied';
  end if;
  if p_page is null or p_page<1 or p_page>10000 or length(coalesce(p_search,''))>100 then
    raise exception using errcode='22023',message='Invalid leaderboard filters';
  end if;

  select coalesce(array_agg(a.section_id),'{}') into allowed_ids from public.scholar_allowed_sections(p_actor) a
    where (p_scope not in ('owned','combined') or a.owned) and (p_scope<>'shared' or not a.owned);
  if p_scope='catalog' then
    select jsonb_build_object('sections',coalesce(jsonb_agg(to_jsonb(cards) order by cards.name,cards.id),'[]')) into result from (
      select s.id,s.name,s.academic_term as term,s.teacher_id,
        concat_ws(' ',case when to_jsonb(owner)->>'title_verified_at' is not null
          and nullif(trim(to_jsonb(owner)->>'professional_title'),'') is not null
          and lower(left(owner.name,char_length(trim(to_jsonb(owner)->>'professional_title'))+1))
            <>lower(trim(to_jsonb(owner)->>'professional_title')||' ')
          then trim(to_jsonb(owner)->>'professional_title') end,owner.name) as teacher_name,
        s.teacher_id=p_actor as owned,
        count(c.student_id)::int as eligible,coalesce(sum(c.verified),0)::int as verified,
        floor(avg(c.verified*100.0/nullif(c.assigned,0)))::int as completion,
        coalesce(k.overall_approved and k.overall_opt_in and k.student_visible,false) as overall
      from public.sections s join public.profiles owner on owner.id=s.teacher_id
      left join public.scholar_scored_completion(allowed_ids) c on c.section_id=s.id
      left join public.section_leaderboard_settings k on k.section_id=s.id
      where s.id=any(allowed_ids) group by s.id,owner.id,k.section_id
    ) cards;
    return result;
  end if;

  if p_section is not null and not (p_section=any(allowed_ids)) then
    raise exception using errcode='42501',message='Leaderboard section unavailable';
  end if;
  select s.* into anchor from public.sections s where s.id=any(allowed_ids)
    and (p_section is null or s.id=p_section) order by s.name,s.id limit 1;
  if anchor.id is null then return jsonb_build_object('reason','no-section','rows','[]'::jsonb,'podium','[]'::jsonb,'total',0,'page',p_page,'pageSize',20); end if;
  anchor_owned := anchor.teacher_id=p_actor;
  reveal_identity := actor_role='teacher' and p_scope<>'overall';
  section_ids := array[anchor.id];
  if actor_role='student' and not exists(select 1 from public.section_leaderboard_settings k where k.section_id=anchor.id and k.student_visible) then
    show_ranking := false;
    hidden_reason := 'hidden';
  end if;

  if p_scope in ('combined','overall') then
    select x.signature into anchor_signature from public.scholar_assignment_sets(array[anchor.id]) x;
    if p_scope='overall' and not exists(select 1 from public.section_leaderboard_settings k where k.section_id=anchor.id
       and k.student_visible and k.overall_opt_in and k.overall_approved) then
      show_ranking := false;
      hidden_reason := 'not-participating';
    elsif nullif(trim(anchor.academic_term),'') is null or anchor_signature is null then
      show_ranking := false;
      hidden_reason := 'no-cohort';
    elsif show_ranking then
      select coalesce(array_agg(s.id),'{}') into candidate_ids from public.sections s
        left join public.section_leaderboard_settings k on k.section_id=s.id
        where s.active and lower(trim(s.academic_term))=lower(trim(anchor.academic_term)) and
          ((p_scope='combined' and s.id=any(allowed_ids)) or
           (p_scope='overall' and k.student_visible and k.overall_opt_in and k.overall_approved));
      select coalesce(array_agg(x.section_id),'{}') into section_ids from public.scholar_assignment_sets(candidate_ids) x where x.signature=anchor_signature;
      if p_scope='combined' then excluded := cardinality(allowed_ids)-cardinality(section_ids); end if;
      if p_scope='overall' and cardinality(section_ids)<2 then
        show_ranking := false;
        hidden_reason := 'no-cohort';
      end if;
    end if;
  end if;

  with completion as materialized (
    select c.*,row_number() over(partition by c.student_id order by c.verified desc,c.completed_at asc nulls last,c.section_id) as enrollment_order
    from public.scholar_scored_completion(case when show_ranking then section_ids else array[anchor.id] end,
      case when not show_ranking then p_actor end) c
    where show_ranking or (actor_role='student' and c.student_id=p_actor)
  ), ranked as materialized (
    select c.*,case when show_ranking and c.verified>0 then rank() over(order by c.verified desc,c.completed_at asc nulls last) end as rank
    from completion c where enrollment_order=1
  ), safe_rows as materialized (
    select r.rank,r.verified as points,r.completed_at,r.verified,r.assigned,r.student_id=p_actor as self,
      case when reveal_identity then r.student_name when r.student_id=p_actor then 'You'
        else split_part(trim(r.student_name),' ',1)||coalesce(' '||left((regexp_match(trim(r.student_name),'\s+(\S+)$'))[1],1)||'.','') end as name,
      case when reveal_identity then r.student_number end as student_number,
      case when reveal_identity then r.student_id end as student_id,
      case when reveal_identity then r.section_id end as section_id
    from ranked r where r.rank is not null or r.student_id=p_actor
  ), matched as materialized (
    select r.* from safe_rows r where r.rank is not null and
      (coalesce(p_search,'')='' or strpos(lower(r.name||' '||coalesce(r.student_number,'')),lower(p_search))>0)
  ) select jsonb_build_object(
    'section',jsonb_build_object('id',anchor.id,'name',anchor.name,'term',anchor.academic_term,'owned',anchor_owned),
    'reason',hidden_reason,'sections',case when show_ranking then cardinality(section_ids) else 0 end,'excluded',excluded,
    'personal',(select jsonb_strip_nulls(jsonb_build_object('name','You','self',true,'verified',c.verified,'assigned',c.assigned,
      'rank',(select r.rank from safe_rows r where r.self))) from completion c where c.student_id=p_actor and c.section_id=anchor.id),
    'podium',coalesce((select jsonb_agg(jsonb_strip_nulls(to_jsonb(r)) order by r.rank,r.name,r.student_id) from
      (select * from safe_rows where rank<=3 order by rank,name,student_id limit 9) r),'[]'::jsonb),
    'podiumTotal',(select count(*) from safe_rows where rank<=3),
    'rows',coalesce((select jsonb_agg(jsonb_strip_nulls(to_jsonb(r)) order by r.rank,r.name,r.student_id) from
      (select * from matched order by rank,name,student_id limit 20 offset (p_page-1)*20) r),'[]'::jsonb),
    'rankingVersion',2,'total',(select count(*) from matched),'page',p_page,'pageSize',20
  ) into result;
  return result;
end;
$$;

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
    from public.scholar_scored_completion(section_ids) c
  ), choices as (
    select c.*,row_number() over(partition by c.student_id order by c.verified desc,c.completed_at asc nulls last,(c.assigned>0) desc,c.section_id) as choice
    from scored c
  ), standings as materialized (
    select c.student_id,c.student_name,c.section_id,c.verified,c.assigned,c.score,c.completed_at,
      case when c.score is not null then rank() over(order by case when c.assigned>0 then c.verified end desc nulls last,c.completed_at asc nulls last) end as rank
    from choices c where c.choice=1
  ), safe_rows as materialized (
    select c.rank,c.verified as points,c.completed_at,c.student_name as name,s.name as section_name,c.verified,c.assigned,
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
    'rankingVersion',2,'page',p_page,'pageSize',20
  ) into result;
  return result;
end;
$$;


revoke all on function public.scholar_scored_completion(bigint[],uuid) from public,anon,authenticated;
revoke all on function public.scholar_leaderboard(uuid,text,bigint,int,text),
  public.faculty_scholar_rankings(uuid,text,bigint,int) from public,anon,authenticated;
grant execute on function public.scholar_leaderboard(uuid,text,bigint,int,text),
  public.faculty_scholar_rankings(uuid,text,bigint,int) to service_role;
notify pgrst, 'reload schema';
commit;

