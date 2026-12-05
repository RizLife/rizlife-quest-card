-- Apply after both scholar leaderboard migrations. Leaves existing coursework untouched.
begin;

create table public.scholar_frame_rules (
  id text primary key check (id ~ '^[a-z][a-z0-9-]{0,31}$'),
  name text not null,
  milestone integer not null unique check (milestone between 0 and 24),
  artwork text check (artwork ~ '^[a-z][a-z0-9-]{0,63}$'),
  description text not null default '',
  position integer not null default 0 check(position between 0 and 999),
  visible boolean not null default true,
  available boolean not null default true
);
insert into public.scholar_frame_rules(id,name,milestone) values
  ('bronze','Bronze Scholar',0),('silver','Silver Explorer',5),('gold','Golden Reformist',10),
  ('emerald','Emerald Patriot',15),('royal','Royal Scholar',20),('conqueror','RizLife Conqueror',24);

create table public.scholar_badge_rules (
  id text primary key,
  name text not null,
  description text not null,
  minimum_verified integer not null check (minimum_verified between 1 and 24),
  minimum_percent integer not null check (minimum_percent between 0 and 100),
  icon text not null check (icon in ('book','compass','edit','monument','trophy')),
  position integer not null check(position between 0 and 999),
  visible boolean not null default true,
  available boolean not null default true
);
insert into public.scholar_badge_rules(id,name,description,minimum_verified,minimum_percent,icon,position) values
  ('first','First Achievement','Verify your first quest.',1,0,'book',1),
  ('explorer','Explorer’s Seal','Verify 40% of your eligible quests.',1,40,'compass',2),
  ('reformist','Reformist’s Medal','Verify 60% of your eligible quests.',1,60,'edit',3),
  ('scholar','Scholar’s Laurel','Verify 80% of your eligible quests.',1,80,'monument',4),
  ('laureate','Laureate’s Crown','Verify every eligible quest.',1,100,'trophy',5);
create table public.scholar_badge_unlocks (
  student_id uuid references public.profiles(id) on delete cascade,
  badge_id text references public.scholar_badge_rules(id),
  earned_at timestamptz not null default now(),
  seen_at timestamptz,
  primary key(student_id,badge_id)
);

create table public.scholar_frame_unlocks (
  student_id uuid references public.profiles(id) on delete cascade,
  frame_id text references public.scholar_frame_rules(id),
  earned_at timestamptz not null default now(),
  seen_at timestamptz,
  primary key (student_id,frame_id)
);
create table public.scholar_frame_preferences (
  student_id uuid primary key,
  frame_id text not null,
  foreign key (student_id,frame_id) references public.scholar_frame_unlocks on delete cascade
);

create table public.scholar_section_awards (
  section_id bigint primary key references public.sections(id) on delete cascade,
  frames_enabled boolean not null default true,
  electronic_attestation boolean not null default false,
  finalized_signature text,
  finalized_term text,
  finalized_at timestamptz,
  finalized_by uuid,
  check ((finalized_signature is null)=(finalized_term is null))
);

create table public.scholar_certificate_templates (
  version integer primary key,
  award_title text not null,
  course_title text not null,
  achievement text not null,
  available boolean not null default false,
  heading text not null default 'Certificate of Completion' check(length(btrim(heading)) between 1 and 70),
  palette text not null default 'ivory' check(palette in ('ivory','parchment','white'))
);
insert into public.scholar_certificate_templates(version,award_title,course_title,achievement,available) values
  (1,'The RizLife Conqueror','Life and Works of Rizal','Completed all 24 required quests with faculty verification.',true);

create table public.scholar_certificates (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null,
  issuer_id uuid not null,
  section_id bigint not null,
  recipient text not null,
  issuer text not null,
  section_name text not null,
  term text not null,
  template_version integer not null references public.scholar_certificate_templates,
  award_title text not null,
  course_title text not null,
  achievement text not null,
  issued_at timestamptz not null default now(),
  verification_origin text not null,
  heading text not null default 'Certificate of Completion',
  palette text not null default 'ivory',
  electronic_attestation boolean not null default false,
  finalized_signature text not null,
  evidence_snapshot jsonb not null,
  replaces uuid references public.scholar_certificates
);
create index scholar_certificates_identity_idx on public.scholar_certificates(student_id,lower(btrim(term)),issued_at desc);
create index scholar_certificates_section_idx on public.scholar_certificates(section_id,issued_at desc);
create table public.scholar_certificate_revocations (
  certificate_id uuid primary key references public.scholar_certificates,
  actor_id uuid not null,
  revoked_at timestamptz not null default now(),
  reason text not null check (length(btrim(reason)) between 3 and 280)
);
create table public.scholar_active_certificates (
  student_id uuid not null,
  term_key text not null,
  certificate_id uuid not null unique references public.scholar_certificates,
  primary key(student_id,term_key)
);
create table public.scholar_certificate_publication (
  certificate_id uuid primary key references public.scholar_certificates,
  token text not null unique check (token ~ '^[a-f0-9]{64}$'),
  display_name text not null check (length(btrim(display_name)) between 1 and 200),
  approved_by uuid not null,
  approved_at timestamptz not null default now(),
  withdrawn_at timestamptz
);
create table public.scholar_public_verification_limits (
  bucket integer primary key check (bucket between 0 and 4095),
  window_start timestamptz not null,
  attempts integer not null check (attempts between 1 and 20)
);
create table public.scholar_award_notices (
  student_id uuid references public.profiles(id) on delete cascade,
  kind text check (kind in ('eligible','issued','revoked','attention')),
  reference text,
  created_at timestamptz not null default now(),
  seen_at timestamptz,
  primary key (student_id,kind,reference)
);

create table public.scholar_catalog_managers (
  teacher_id uuid primary key references public.profiles(id) on delete cascade
);
create table public.scholar_catalog_audit (
  id bigint generated always as identity primary key,
  actor_id uuid not null,
  action text not null,
  reward_key text not null,
  changed_at timestamptz not null default now()
);

do $$
declare name text;
begin
  foreach name in array array['scholar_frame_rules','scholar_frame_unlocks','scholar_frame_preferences','scholar_section_awards',
    'scholar_badge_rules','scholar_badge_unlocks',
    'scholar_certificate_templates','scholar_certificates','scholar_certificate_revocations','scholar_active_certificates',
    'scholar_award_notices','scholar_certificate_publication','scholar_public_verification_limits',
    'scholar_catalog_managers','scholar_catalog_audit'] loop
    execute format('alter table public.%I enable row level security',name);
    execute format('revoke all on table public.%I from public, anon, authenticated, service_role',name);
  end loop;
end $$;

create function public.scholar_public_verify(p_token text,p_bucket integer) returns jsonb
language plpgsql security definer set search_path='' as $$
declare
  accepted integer;
  current_window timestamptz := date_trunc('minute',clock_timestamp());
begin
  if p_token is null or p_token !~ '^[a-f0-9]{64}$' or p_bucket is null or p_bucket not between 0 and 4095 then return null; end if;
  insert into public.scholar_public_verification_limits as rate(bucket,window_start,attempts)
  values (p_bucket,current_window,1)
  on conflict (bucket) do update set window_start=excluded.window_start,
    attempts=case when rate.window_start < excluded.window_start then 1 else rate.attempts+1 end
  where rate.window_start < excluded.window_start or (rate.window_start=excluded.window_start and rate.attempts<20)
  returning attempts into accepted;
  if not found then return jsonb_build_object('limited',true); end if;
  return (select jsonb_build_object(
    'certificateId',c.id,'recipient',p.display_name,'achievementTitle',c.award_title,
    'issuedAt',c.issued_at,'revoked',r.certificate_id is not null)
    from public.scholar_certificate_publication p
    join public.scholar_certificates c on c.id=p.certificate_id
    left join public.scholar_certificate_revocations r on r.certificate_id=c.id
    where p.token=p_token and p.withdrawn_at is null);
end $$;
revoke execute on function public.scholar_public_verify(text,integer) from public,anon,authenticated;
grant execute on function public.scholar_public_verify(text,integer) to service_role;

create function public.scholar_final_signature(p_section bigint) returns text
language sql stable set search_path='' as $$
  select encode(sha256(convert_to(a.signature || ':' || string_agg(q.id::text,',' order by q.quest_slot),'UTF8')),'hex')
  from public.scholar_assignment_sets(array[p_section]) a
  join public.quests q on q.section_id=a.section_id and q.active and not coalesce(q.draft,false)
  group by a.signature
  having count(*)=24 and count(distinct q.quest_slot)=24 and min(q.quest_slot)=1 and max(q.quest_slot)=24
$$;

create function public.scholar_issuer_name(p_profile public.profiles) returns text
language sql stable set search_path='' as $$
  select concat_ws(' ',case when to_jsonb(p_profile)->>'title_verified_at' is not null
      and nullif(btrim(to_jsonb(p_profile)->>'professional_title'),'') is not null
      and lower(left(p_profile.name,length(btrim(to_jsonb(p_profile)->>'professional_title'))+1))
        <> lower(btrim(to_jsonb(p_profile)->>'professional_title')||' ')
      then btrim(to_jsonb(p_profile)->>'professional_title') end,p_profile.name)
$$;

create function public.scholar_sync_rewards(p_student uuid) returns void
language plpgsql security definer set search_path='' as $$
declare owned bigint[];
begin
  select array_agg(section_id) into owned from public.scholar_allowed_sections(p_student);
  if owned is null then return; end if;
  with progress as materialized (select * from public.scholar_completion(owned,p_student)),
  earned as (
    insert into public.scholar_frame_unlocks(student_id,frame_id,seen_at)
    select p_student,r.id,case when r.milestone=0 then now() end
    from public.scholar_frame_rules r
    where r.available and exists (
      select 1 from progress c left join public.scholar_section_awards a using(section_id)
      where coalesce(a.frames_enabled,true) and c.verified>=r.milestone
        and (r.milestone<>24 or public.scholar_final_signature(c.section_id) is not null))
    on conflict do nothing returning frame_id
  ), badges as (
    insert into public.scholar_badge_unlocks(student_id,badge_id)
    select p_student,b.id from public.scholar_badge_rules b
    where b.available and exists(select 1 from progress c where c.assigned>0 and c.verified>=b.minimum_verified
      and 100*c.verified>=b.minimum_percent*c.assigned)
    on conflict do nothing returning badge_id
  )
  insert into public.scholar_award_notices(student_id,kind,reference)
  select p_student,'eligible',s.id::text||':'||a.finalized_term
  from progress c join public.scholar_section_awards a using(section_id) join public.sections s on s.id=c.section_id
  where c.verified=24 and a.finalized_signature=public.scholar_final_signature(s.id)
    and a.finalized_term=btrim(s.academic_term)
  on conflict do nothing;
end $$;

create function public.scholar_review_reward_trigger() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  if new.status='verified' then
    perform public.scholar_sync_rewards(new.student_id);
  elsif tg_op='UPDATE' and old.status='verified' then
    insert into public.scholar_award_notices(student_id,kind,reference)
    select d.student_id,'attention',d.id::text
    from public.scholar_active_certificates a join public.scholar_certificates d on d.id=a.certificate_id
    join public.quests q on q.id=new.quest_id and q.section_id=d.section_id
    where d.student_id=new.student_id
    on conflict do nothing;
  end if;
  return new;
end $$;
create trigger scholar_review_rewards after insert or update of status on public.submissions
for each row execute function public.scholar_review_reward_trigger();

create function public.scholar_student_rewards(p_actor uuid,p_action text default 'read',p_frame text default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare result jsonb;
begin
  if not exists(select 1 from public.profiles where id=p_actor and active and role='student') then
    raise exception using errcode='42501', message='Student account required';
  end if;
  if p_action in ('read','equip') then perform public.scholar_sync_rewards(p_actor); end if;
  if p_action='equip' then
    if p_frame is null then
      delete from public.scholar_frame_preferences where student_id=p_actor;
    elsif exists(select 1 from public.scholar_frame_unlocks where student_id=p_actor and frame_id=p_frame) then
      insert into public.scholar_frame_preferences values(p_actor,p_frame)
      on conflict(student_id) do update set frame_id=excluded.frame_id;
    else
      raise exception using errcode='42501', message='This frame is locked';
    end if;
  elsif p_action not in ('read','claim','inspect') then
    raise exception using errcode='22023', message='Invalid reward action';
  end if;
  if p_action='claim' then
    with frames as (
      update public.scholar_frame_unlocks set seen_at=now() where student_id=p_actor and seen_at is null returning frame_id
    ), badges as (
      update public.scholar_badge_unlocks set seen_at=now() where student_id=p_actor and seen_at is null returning badge_id
    ), notices as (
      update public.scholar_award_notices set seen_at=now() where student_id=p_actor and seen_at is null returning kind,reference
    )
    select jsonb_build_object('frames',coalesce((select jsonb_agg(r.name) from frames f join public.scholar_frame_rules r on r.id=f.frame_id),'[]'),
      'unlockedFrames',coalesce((select jsonb_agg(jsonb_build_object('id',r.id,'name',r.name,'artwork',r.artwork,
        'description',r.description,'milestone',r.milestone) order by r.milestone)
        from frames f join public.scholar_frame_rules r on r.id=f.frame_id),'[]'),
      'badges',coalesce((select jsonb_agg(r.name) from badges b join public.scholar_badge_rules r on r.id=b.badge_id),'[]'),
      'notices',coalesce((select jsonb_agg(kind) from notices),'[]'),
      'awardNotices',coalesce((select jsonb_agg(jsonb_build_object('kind',n.kind,'section',coalesce(c.section_name,s.name)))
        from notices n
        left join public.scholar_certificates c on c.id=case when n.kind<>'eligible' then n.reference::uuid end and c.student_id=p_actor
        left join public.sections s on s.id=case when n.kind='eligible' then split_part(n.reference,':',1)::bigint end
        where n.kind<>'eligible' or not exists(select 1 from public.scholar_certificates issued
          where issued.student_id=p_actor and issued.section_id=s.id and issued.section_id::text||':'||issued.term=n.reference)),'[]')) into result;
    return result;
  end if;
  return jsonb_build_object(
    'frames',coalesce((select jsonb_agg(jsonb_build_object('id',r.id,'name',r.name,'milestone',r.milestone,'artwork',r.artwork,
      'description',r.description,'available',r.available,'unlocked',u.frame_id is not null) order by r.position,r.milestone)
      from public.scholar_frame_rules r left join public.scholar_frame_unlocks u on u.frame_id=r.id and u.student_id=p_actor
      where r.visible or u.frame_id is not null),'[]'),
    'equipped',(select frame_id from public.scholar_frame_preferences where student_id=p_actor),
    'hasNotices',exists(select 1 from public.scholar_frame_unlocks where student_id=p_actor and seen_at is null)
      or exists(select 1 from public.scholar_badge_unlocks where student_id=p_actor and seen_at is null)
      or exists(select 1 from public.scholar_award_notices where student_id=p_actor and seen_at is null),
    'progress',coalesce((select jsonb_agg(jsonb_build_object('sectionId',s.id,'section',s.name,'term',s.academic_term,'verified',c.verified,'assigned',c.assigned,
      'finalized',coalesce(a.finalized_signature=public.scholar_final_signature(s.id) and a.finalized_term=btrim(s.academic_term),false),
      'framesEnabled',coalesce(a.frames_enabled,true))) from public.scholar_completion(
        array(select section_id from public.scholar_allowed_sections(p_actor)),p_actor) c
      join public.sections s on s.id=c.section_id left join public.scholar_section_awards a on a.section_id=s.id),'[]'),
    'certificates',coalesce((select jsonb_agg(jsonb_build_object('id',item.id,'sectionId',item.section_id,'section',item.section_name,'term',item.term,
      'issuer',item.issuer,'issuedAt',item.issued_at,'revoked',rev.certificate_id is not null) order by item.issued_at desc)
      from (select * from public.scholar_certificates where student_id=p_actor order by issued_at desc limit 50) item
      left join public.scholar_certificate_revocations rev on rev.certificate_id=item.id),'[]'));
end $$;

create function public.scholar_frame_map(p_actor uuid,p_ids uuid[]) returns jsonb
language sql stable security definer set search_path='' as $$
  select jsonb_build_object('frames',coalesce(jsonb_object_agg(f.student_id,jsonb_build_object('id',f.frame_id,'artwork',r.artwork)),'{}'),
    'badges',(select jsonb_agg(jsonb_build_object('name',b.name,'description',b.description,'icon',b.icon,
      'earned',u.badge_id is not null) order by b.position,b.id) from public.scholar_badge_rules b
      left join public.scholar_badge_unlocks u on u.badge_id=b.id and u.student_id=p_actor
      where (b.visible or u.badge_id is not null)
        and exists(select 1 from public.profiles p where p.id=p_actor and p.role='student' and p.active)))
  from public.scholar_frame_preferences f
  join public.scholar_frame_rules r on r.id=f.frame_id
  where coalesce(cardinality(p_ids),0)<=128 and f.student_id=any(p_ids)
    and exists(select 1 from public.profiles p where p.id=p_actor and p.active)
$$;

revoke execute on function public.scholar_final_signature(bigint),public.scholar_issuer_name(public.profiles),public.scholar_sync_rewards(uuid),
  public.scholar_review_reward_trigger(),public.scholar_student_rewards(uuid,text,text),public.scholar_frame_map(uuid,uuid[])
  from public,anon,authenticated;
grant execute on function public.scholar_student_rewards(uuid,text,text),public.scholar_frame_map(uuid,uuid[]) to service_role;

create function public.scholar_certificate_workspace(p_actor uuid,p_action text,p_input jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  actor public.profiles%rowtype;
  sections bigint[];
  picked bigint[];
  target bigint := (p_input->>'section')::bigint;
  token uuid := (p_input->>'id')::uuid;
  owner boolean;
  klass public.sections%rowtype;
  record public.scholar_certificates%rowtype;
  template public.scholar_certificate_templates%rowtype;
  sig text;
  term_key text;
  item jsonb;
  cert_id uuid;
  replacement uuid;
  total int := 0;
  page int := coalesce((p_input->>'page')::int,1);
  query text := lower(coalesce(p_input->>'search',''));
begin
  select * into actor from public.profiles where id=p_actor and active;
  if not found then raise exception using errcode='42501',message='Account required'; end if;
  if p_action in ('document','verify','revoke','publish','withdraw') then
    select * into record from public.scholar_certificates where id=token;
    if not found then return null; end if;
    if p_action='verify' then
      if actor.role<>'teacher' then raise exception using errcode='42501',message='Faculty verification required'; end if;
      return jsonb_build_object('id',record.id,'awardTitle',record.award_title,'courseTitle',record.course_title,'issuedAt',record.issued_at,
        'recipientMatches',case when p_input ? 'recipient' then lower(btrim(p_input->>'recipient'))=lower(btrim(record.recipient)) end,
        'revoked',exists(select 1 from public.scholar_certificate_revocations where certificate_id=record.id));
    end if;
    if p_action='document' then
      if not (actor.id=record.student_id or exists(select 1 from public.scholar_allowed_sections(p_actor) s where s.section_id=record.section_id)
        or (actor.role='teacher' and record.issuer_id=p_actor and not exists(select 1 from public.sections s where s.id=record.section_id))) then
        return null;
      end if;
      if exists(select 1 from public.scholar_certificate_revocations where certificate_id=record.id) then
        raise exception using errcode='22023',message='This certificate has been revoked';
      end if;
      return (to_jsonb(record)-'evidence_snapshot'-'student_id'-'issuer_id') ||
        jsonb_build_object('public_token',(select p.token from public.scholar_certificate_publication p where p.certificate_id=record.id));
    end if;
    perform 1 from public.sections where id=record.section_id and teacher_id=p_actor for update;
    if actor.role<>'teacher' or (not found and not (record.issuer_id=p_actor and not exists(select 1 from public.sections s where s.id=record.section_id))) then
      raise exception using errcode='42501',message='Class owner required';
    end if;
    if p_action='publish' then
      if exists(select 1 from public.scholar_certificate_revocations where certificate_id=record.id) then
        raise exception using errcode='22023',message='Revoked certificates cannot be published';
      end if;
      insert into public.scholar_certificate_publication(certificate_id,token,display_name,approved_by)
      values(record.id,p_input->>'publicToken',btrim(p_input->>'displayName'),p_actor)
      on conflict(certificate_id) do update set display_name=excluded.display_name,approved_by=excluded.approved_by,
        token=case when scholar_certificate_publication.withdrawn_at is null then scholar_certificate_publication.token else excluded.token end,
        approved_at=now(),withdrawn_at=null;
      return jsonb_build_object('published',true);
    end if;
    if p_action='withdraw' then
      update public.scholar_certificate_publication set withdrawn_at=coalesce(withdrawn_at,now()) where certificate_id=record.id;
      return jsonb_build_object('withdrawn',true);
    end if;
    insert into public.scholar_certificate_revocations values(record.id,p_actor,now(),btrim(p_input->>'reason'));
    delete from public.scholar_active_certificates where certificate_id=record.id;
    insert into public.scholar_award_notices values(record.student_id,'revoked',record.id::text,now(),null) on conflict do nothing;
    return jsonb_build_object('revoked',true);
  end if;
  if actor.role<>'teacher' then raise exception using errcode='42501',message='Faculty account required'; end if;
  select coalesce(array_agg(section_id),'{}') into sections from public.scholar_allowed_sections(p_actor);
  if target is not null and not target=any(sections) then raise exception using errcode='42501',message='Class unavailable'; end if;
  if p_action='rules' then
    return (select jsonb_agg(to_jsonb(r) order by r.milestone) from public.scholar_frame_rules r);
  end if;
  if p_action='counts' and target is not null then
    return (select jsonb_build_object('section',s.name,
      'finalized',coalesce(a.finalized_signature=public.scholar_final_signature(s.id) and a.finalized_term=btrim(s.academic_term),false),
      'eligible',count(*) filter(where c.assigned=24 and c.verified=24 and d.certificate_id is null),
      'verified',coalesce(sum(c.verified),0),'assigned',coalesce(sum(c.assigned),0))
      from public.sections s left join public.scholar_section_awards a on a.section_id=s.id
      left join public.scholar_completion(array[target]) c on c.section_id=s.id
      left join public.scholar_active_certificates d on d.student_id=c.student_id and d.term_key=lower(btrim(s.academic_term))
      where s.id=target group by s.id,a.finalized_signature,a.finalized_term);
  end if;
  if p_action='student-progress' and target is not null then
    return (select jsonb_build_object('name',c.student_name,'section',s.name,'verified',c.verified,'assigned',c.assigned,
      'frame',f.name,'issued',d.certificate_id is not null,
      'eligible',coalesce(c.verified=24 and a.finalized_signature=public.scholar_final_signature(s.id)
        and a.finalized_term=btrim(s.academic_term),false))
      from public.scholar_completion(array[target],(p_input->>'student')::uuid) c join public.sections s on s.id=c.section_id
      left join public.scholar_section_awards a on a.section_id=s.id
      left join public.scholar_frame_preferences p on p.student_id=c.student_id
      left join public.scholar_frame_rules f on f.id=p.frame_id
      left join public.scholar_active_certificates d on d.student_id=c.student_id and d.term_key=lower(btrim(s.academic_term)));
  end if;
  if p_action='list' then
    picked := case when target is not null then array[target] else array(
      select section_id from public.scholar_allowed_sections(p_actor) where owned) end;
    return jsonb_build_object(
      'canManageRewards',exists(select 1 from public.scholar_catalog_managers where teacher_id=p_actor),
      'sections',coalesce((select jsonb_agg(jsonb_build_object('id',s.id,'name',s.name,'term',s.academic_term,
        'owned',s.teacher_id=p_actor,'teacherId',s.teacher_id,'teacher',public.scholar_issuer_name(p),'framesEnabled',coalesce(a.frames_enabled,true),
        'attestation',coalesce(a.electronic_attestation,false),
        'finalized',coalesce(a.finalized_term=btrim(s.academic_term) and a.finalized_signature=public.scholar_final_signature(s.id),false))
        order by s.name,s.id) from public.sections s join public.profiles p on p.id=s.teacher_id
        left join public.scholar_section_awards a on a.section_id=s.id where s.id=any(sections)),'[]'),
      'frames',(select jsonb_agg(to_jsonb(r) order by r.milestone) from public.scholar_frame_rules r),
      'templates',case when exists(select 1 from public.scholar_allowed_sections(p_actor) where owned)
        then (select jsonb_agg(jsonb_build_object('version',t.version,'heading',t.heading,'available',t.available) order by t.version desc)
          from (select * from public.scholar_certificate_templates order by version desc limit 20) t) end,
      'rows',case when p_input->>'panel' in ('directory','history') then '[]'::jsonb else coalesce((
        with roster as (
          select e.student_id,e.section_id,p.name from public.section_students e
          join public.profiles p on p.id=e.student_id and p.active and p.role='student'
          where e.section_id=any(picked) and (query='' or strpos(lower(p.name),query)>0)
          order by lower(p.name),e.student_id,e.section_id limit 26 offset ((page-1)*25)
        )
        select jsonb_agg(jsonb_build_object('student',r.student_id,'name',r.name,'section',r.section_id,'verified',c.verified,
          'eligible',coalesce(c.verified=24 and a.finalized_term=btrim(s.academic_term) and a.finalized_signature=public.scholar_final_signature(s.id),false),
          'frame',f.frame_id,'artwork',fr.artwork,'active',d.certificate_id is not null) order by lower(r.name),r.student_id,r.section_id)
        from roster r cross join lateral public.scholar_completion(array[r.section_id],r.student_id) c
        join public.sections s on s.id=r.section_id left join public.scholar_section_awards a on a.section_id=r.section_id
        left join public.scholar_frame_preferences f on f.student_id=r.student_id
        left join public.scholar_frame_rules fr on fr.id=f.frame_id
        left join public.scholar_active_certificates d on d.student_id=r.student_id and d.term_key=lower(btrim(s.academic_term))
      ),'[]') end,
      'history',case when p_input->>'panel' in ('directory','recipients') then '[]'::jsonb else coalesce((select jsonb_agg(to_jsonb(h) order by h.issued_at desc,h.id) from (
        select d.id,d.recipient,d.section_id,d.section_name,d.term,d.issued_at,d.replaces,
          pub.certificate_id is not null and pub.withdrawn_at is null as public_visible,
          v.reason,v.revoked_at,coalesce(n.verified<>24 or n.verified is null or d.finalized_signature is distinct from public.scholar_final_signature(d.section_id)
          or d.term is distinct from btrim(s.academic_term),true) as needs_review
        from public.scholar_certificates d
        left join public.sections s on s.id=d.section_id
        left join public.scholar_certificate_revocations v on v.certificate_id=d.id
        left join public.scholar_certificate_publication pub on pub.certificate_id=d.id
        left join lateral public.scholar_completion(array[d.section_id],d.student_id) n on true
        where (d.section_id=any(picked) or (target is null and s.id is null and d.issuer_id=p_actor))
          and (query='' or strpos(lower(d.recipient),query)>0)
        order by d.issued_at desc,d.id limit 26 offset ((page-1)*25)) h),'[]') end
    );
  end if;
  if p_action in ('finalize','settings','preview','attestation') then
    select * into klass from public.sections where id=target and teacher_id=p_actor and active for update;
    if not found then raise exception using errcode='42501',message='Class owner required'; end if;
    if p_action='settings' then
      insert into public.scholar_section_awards(section_id,frames_enabled) values(target,(p_input->>'enabled')::boolean)
      on conflict(section_id) do update set frames_enabled=excluded.frames_enabled;
      return jsonb_build_object('saved',true);
    end if;
    if p_action='attestation' then
      insert into public.scholar_section_awards(section_id,electronic_attestation) values(target,(p_input->>'enabled')::boolean)
      on conflict(section_id) do update set electronic_attestation=excluded.electronic_attestation;
      return jsonb_build_object('saved',true);
    end if;
    sig := public.scholar_final_signature(target);
    if sig is null or nullif(btrim(klass.academic_term),'') is null then
      raise exception using errcode='22023',message='Publish all 24 quest slots and record an academic term first';
    end if;
    if p_action='finalize' then
      insert into public.scholar_section_awards(section_id,finalized_signature,finalized_term,finalized_at,finalized_by)
      values(target,sig,btrim(klass.academic_term),now(),p_actor)
      on conflict(section_id) do update set finalized_signature=excluded.finalized_signature,finalized_term=excluded.finalized_term,
        finalized_at=excluded.finalized_at,finalized_by=excluded.finalized_by;
      insert into public.scholar_award_notices(student_id,kind,reference)
      select c.student_id,'eligible',target::text||':'||btrim(klass.academic_term)
      from public.scholar_completion(array[target]) c
      where c.verified=24 and c.assigned=24
      on conflict do nothing;
      return jsonb_build_object('finalized',true);
    end if;
  end if;
  select * into template from public.scholar_certificate_templates t where
    case when p_action='preview' and p_input->>'template' is not null then t.version=(p_input->>'template')::int else t.available end
    order by version desc limit 1;
  if not found then raise exception using errcode='22023',message='Certificate template unavailable'; end if;
  if p_action='preview' then
    select c.student_name into sig from public.scholar_completion(array[target],(p_input->>'student')::uuid) c;
    if sig is null then return null; end if;
    return jsonb_build_object('recipient',sig,'issuer',public.scholar_issuer_name(actor),'section_name',klass.name,
      'term',klass.academic_term,'template_version',template.version,'award_title',template.award_title,
      'course_title',template.course_title,'achievement',template.achievement,'issued_at',now(),
      'heading',template.heading,'palette',template.palette,'electronic_attestation',
      coalesce((select electronic_attestation from public.scholar_section_awards where section_id=target),false));
  end if;
  if p_action<>'issue' or jsonb_typeof(p_input->'recipients') is distinct from 'array'
    or jsonb_array_length(p_input->'recipients') not between 1 and 50 then
    raise exception using errcode='22023',message='Choose 1 to 50 eligible recipients';
  end if;
  for item in select value from jsonb_array_elements(p_input->'recipients')
    order by (value->>'section')::bigint,value->>'student'
  loop
    target := (item->>'section')::bigint;
    select * into klass from public.sections where id=target and teacher_id=p_actor and active for update;
    if not found then raise exception using errcode='42501',message='Only class owners may issue certificates'; end if;
    sig := public.scholar_final_signature(target);
    term_key := lower(btrim(klass.academic_term));
    if sig is null or nullif(term_key,'') is null or not exists(
      select 1 from public.scholar_section_awards a where a.section_id=target and a.finalized_signature=sig
        and a.finalized_term=btrim(klass.academic_term)) then
      raise exception using errcode='22023',message='Finalize the current 24 published quests before issuing';
    end if;
    select d.id into replacement from public.scholar_certificates d join public.scholar_certificate_revocations v on v.certificate_id=d.id
      where d.student_id=(item->>'student')::uuid and lower(btrim(d.term))=term_key order by d.issued_at desc,d.id limit 1;
    insert into public.scholar_certificates(student_id,issuer_id,section_id,recipient,issuer,section_name,term,template_version,
      award_title,course_title,achievement,verification_origin,heading,palette,electronic_attestation,finalized_signature,evidence_snapshot,replaces)
    select c.student_id,p_actor,target,c.student_name,public.scholar_issuer_name(actor),klass.name,btrim(klass.academic_term),
      template.version,template.award_title,template.course_title,template.achievement,
      coalesce(p_input->>'verificationOrigin','https://rizlife-faculty.vercel.app'),template.heading,template.palette,
      coalesce((select electronic_attestation from public.scholar_section_awards where section_id=target),false),sig,
      (select jsonb_agg(jsonb_build_array(q.quest_slot,q.id,a.id) order by q.quest_slot)
        from public.quests q cross join lateral (select id from public.submissions
          where quest_id=q.id and student_id=c.student_id order by id desc limit 1) a
        where q.section_id=target and q.active and not coalesce(q.draft,false)),replacement
    from public.scholar_completion(array[target],(item->>'student')::uuid) c
    where c.verified=24 and c.assigned=24 and public.scholar_final_signature(target)=sig
    returning id into cert_id;
    if not found then raise exception using errcode='22023',message='A selected student no longer meets the completion requirements'; end if;
    insert into public.scholar_active_certificates values((item->>'student')::uuid,term_key,cert_id);
    insert into public.scholar_award_notices values((item->>'student')::uuid,'issued',cert_id::text,now(),null);
    total := total+1;
  end loop;
  return jsonb_build_object('issued',total);
end $$;
revoke execute on function public.scholar_certificate_workspace(uuid,text,jsonb) from public,anon,authenticated;
grant execute on function public.scholar_certificate_workspace(uuid,text,jsonb) to service_role;

create function public.scholar_notice_pending(p_actor uuid) returns boolean
language sql stable security definer set search_path='' as $$
  select exists(select 1 from public.profiles where id=p_actor and active and role='student') and
    (exists(select 1 from public.scholar_frame_unlocks where student_id=p_actor and seen_at is null)
      or exists(select 1 from public.scholar_badge_unlocks where student_id=p_actor and seen_at is null)
      or exists(select 1 from public.scholar_award_notices where student_id=p_actor and seen_at is null))
$$;
create function public.scholar_student_refresh(p_actor uuid) returns jsonb
language sql stable security definer set search_path='' as $$
  select jsonb_build_object('revision',coalesce((select id from public.review_events
    where student_id=p_actor order by id desc limit 1),0),'awardPending',public.scholar_notice_pending(p_actor))
  where exists(select 1 from public.profiles where id=p_actor and active and role='student')
$$;

create function public.scholar_catalog_manage(p_actor uuid,p_action text,p_data jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  allowed boolean;
  reward_key text := p_data->>'id';
  version int;
begin
  select exists(select 1 from public.scholar_catalog_managers m join public.profiles p on p.id=m.teacher_id
    where m.teacher_id=p_actor and p.active and p.role='teacher') into allowed;
  if p_action='access' then return jsonb_build_object('allowed',allowed); end if;
  if not allowed then raise exception using errcode='42501',message='Institution-wide rewards permission required'; end if;
  if p_action='read' then
    return jsonb_build_object(
      'frames',(select jsonb_agg(to_jsonb(r) order by r.position,r.milestone) from public.scholar_frame_rules r),
      'badges',(select jsonb_agg(to_jsonb(b) order by b.position,b.id) from public.scholar_badge_rules b),
      'templates',(select jsonb_agg(to_jsonb(t) order by t.version desc) from
        (select * from public.scholar_certificate_templates order by version desc limit 30) t));
  end if;
  if p_action='frame' then
    update public.scholar_frame_rules set name=p_data->>'name',description=p_data->>'description',
      artwork=p_data->>'artwork',position=(p_data->>'position')::int,
      visible=(p_data->>'visible')::boolean,available=(p_data->>'available')::boolean where id=reward_key;
  elsif p_action='badge' then
    update public.scholar_badge_rules set name=p_data->>'name',description=p_data->>'description',
      icon=p_data->>'icon',minimum_verified=(p_data->>'minimum_verified')::int,
      minimum_percent=(p_data->>'minimum_percent')::int,position=(p_data->>'position')::int,
      visible=(p_data->>'visible')::boolean,available=(p_data->>'available')::boolean where id=reward_key;
  elsif p_action='template' then
    lock table public.scholar_certificate_templates in share row exclusive mode;
    select coalesce(max(t.version),0)+1 into version from public.scholar_certificate_templates t;
    insert into public.scholar_certificate_templates(version,heading,award_title,course_title,achievement,palette,available)
    values(version,p_data->>'heading',p_data->>'award_title',p_data->>'course_title',p_data->>'achievement',p_data->>'palette',false);
    reward_key := version::text;
  elsif p_action='template-status' then
    update public.scholar_certificate_templates t set available=(p_data->>'available')::boolean
    where t.version=(p_data->>'id')::int;
  else
    raise exception using errcode='22023',message='Invalid catalog action';
  end if;
  if not found then raise exception using errcode='22023',message='Reward definition unavailable'; end if;
  insert into public.scholar_catalog_audit(actor_id,action,reward_key) values(p_actor,p_action,reward_key);
  return jsonb_build_object('saved',true,'version',version);
end $$;
revoke execute on function public.scholar_catalog_manage(uuid,text,jsonb),public.scholar_notice_pending(uuid),public.scholar_student_refresh(uuid) from public,anon,authenticated;
grant execute on function public.scholar_catalog_manage(uuid,text,jsonb),public.scholar_student_refresh(uuid) to service_role;
notify pgrst, 'reload schema';
commit;
