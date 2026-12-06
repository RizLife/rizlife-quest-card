-- Apply after the enrollment, evidence safety, and scholar rewards migrations.
begin;

create table if not exists public.academic_terms (
  id bigint generated always as identity primary key,
  label text not null unique check (length(btrim(label)) between 1 and 100),
  ends_at timestamptz not null
);
alter table public.sections add column if not exists term_id bigint references public.academic_terms;
alter table public.sections add column if not exists archived_at timestamptz;
alter table public.submissions add column if not exists evidence_removed_at timestamptz;
alter table public.profiles add column if not exists retired_at timestamptz;

-- Retired students keep their authorized faculty roster and review history.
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
join public.profiles p on p.id=a.student_id and p.role='student' and (p.active or p.retired_at is not null)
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
join public.profiles p on p.id=m.student_id and p.role='student' and (p.active or p.retired_at is not null)
left join public.quests q on q.section_id=s.id and q.active
left join public.faculty_latest_attempts a on a.student_id=p.id and a.quest_id=q.id
group by p.id,p.name,p.student_number,m.section_id,s.name,s.teacher_id,s.academic_term;

create index if not exists submission_image_reference_idx on public.submissions(evidence)
  where evidence_type='image' and evidence_removed_at is null;
-- Signed responses are produced by the server. Browser roles cannot mutate or
-- read this bucket directly, even if another permissive Storage policy exists.
drop policy if exists rizlife_evidence_server_only on storage.objects;
create policy rizlife_evidence_server_only on storage.objects as restrictive for all to anon,authenticated
  using (bucket_id <> 'submission-evidence') with check (bucket_id <> 'submission-evidence');

create table if not exists public.lifecycle_admins (
  id uuid primary key references public.profiles(id) on delete cascade
);
create table if not exists public.evidence_retention (
  singleton boolean primary key default true check(singleton),
  starts_at text check(starts_at in ('term_end','grace_end','archive')),
  evidence_days integer check(evidence_days between 0 and 3650),
  orphan_days integer check(orphan_days between 1 and 3650),
  approval_reference text check(length(btrim(approval_reference)) between 1 and 280),
  enabled boolean not null default false,
  check(not enabled or (starts_at is not null and evidence_days is not null and approval_reference is not null))
);
insert into public.evidence_retention(singleton) values(true) on conflict do nothing;

create table if not exists public.academic_holds (
  id bigint generated always as identity primary key,
  section_id bigint not null references public.sections on delete restrict,
  student_id uuid,
  reason text not null check(length(btrim(reason)) between 3 and 280),
  released_at timestamptz
);
create index if not exists active_academic_holds_idx on public.academic_holds(section_id,student_id) where released_at is null;

create table if not exists public.evidence_cleanup_queue (
  path text primary key,
  source text not null check(source in ('retention','orphan')),
  upload_until timestamptz,
  fenced_at timestamptz,
  lease uuid,
  next_at timestamptz not null default now(),
  attempts integer not null default 0,
  removed_at timestamptz,
  last_error text
);
create index if not exists evidence_cleanup_due_idx on public.evidence_cleanup_queue(next_at) where removed_at is null;
alter table public.evidence_cleanup_queue add column if not exists authorized_lease uuid;
alter table public.evidence_cleanup_queue add column if not exists dispatch_started_at timestamptz;
create index if not exists evidence_cleanup_unresolved_dispatch_idx on public.evidence_cleanup_queue(path)
  where dispatch_started_at is not null and removed_at is null;
create table if not exists public.lifecycle_audit (
  id bigint generated always as identity primary key,
  recorded_at timestamptz not null default now(), actor uuid,
  action text not null, detail jsonb not null default '{}'
);
do $$ declare name text; begin
  foreach name in array array['academic_terms','lifecycle_admins','evidence_retention','academic_holds','evidence_cleanup_queue','lifecycle_audit'] loop
    execute format('alter table public.%I enable row level security',name);
    execute format('revoke all on public.%I from public,anon,authenticated',name);
  end loop;
end $$;

-- Keep the existing active flag for read access and certificate operations.
create or replace function public.academic_section_state(p_section bigint)
returns text language sql stable set search_path='' as $$
  select case when s.archived_at is not null then 'archived'
    when not s.active then 'inactive'
    when t.ends_at + interval '168 hours' <= now() then 'completed'
    when t.ends_at <= now() then 'grace' else 'active' end
  from public.sections s left join public.academic_terms t on t.id=s.term_id where s.id=p_section
$$;

create or replace function public.lifecycle_lock_path(p_path text)
returns void language sql set search_path='' as $$
  select pg_advisory_xact_lock(hashtextextended('rizlife:evidence:'||p_path,0))
$$;

-- The trusted upload calls this before touching Storage. A fenced key is never
-- reused, including after an ambiguous or delayed Storage response.
create or replace function public.evidence_reserve_upload(p_path text)
returns boolean language plpgsql security definer set search_path='' as $$
begin
  if p_path is null or length(p_path)>500 or p_path !~ '^[0-9a-f-]{36}/[0-9]+/[a-zA-Z0-9_-]+[.](jpg|png|webp)$' then
    raise exception 'Invalid evidence path' using errcode='22023';
  end if;
  perform public.lifecycle_lock_path(p_path);
  insert into public.evidence_cleanup_queue(path,source,upload_until,next_at)
  values(p_path,'orphan',now()+interval '15 minutes',now()+interval '15 minutes')
  on conflict(path) do update set upload_until=excluded.upload_until
    where public.evidence_cleanup_queue.fenced_at is null;
  return found;
end $$;

create or replace function public.guard_academic_write()
returns trigger language plpgsql security definer set search_path='' as $$
declare section bigint; phase text;
begin
  if tg_table_name='submissions' then
    select q.section_id into section from public.quests q where q.id=new.quest_id;
  elsif tg_op='DELETE' then
    section:=old.section_id;
  else
    section:=new.section_id;
  end if;
  perform 1 from public.sections where id=section for share;
  phase:=public.academic_section_state(section);
  if phase not in ('active','grace') and not(tg_table_name='submissions' and tg_op='UPDATE' and phase='completed') then
    raise exception 'This section is closed for this change' using errcode='42501';
  end if;
  if tg_op='INSERT' and tg_table_name in ('submissions','section_students','pending_student_requests') then
    perform 1 from public.profiles where id=new.student_id for share;
    if exists(select 1 from public.profiles where id=new.student_id and retired_at is not null) then
      raise exception 'This student account is retired' using errcode='42501';
    end if;
  end if;
  if tg_table_name='submissions' and tg_op='INSERT' then
    if new.evidence_removed_at is not null then raise exception 'Invalid evidence state' using errcode='42501'; end if;
    if new.evidence_type='image' then
      perform public.lifecycle_lock_path(new.evidence);
      if exists(select 1 from public.evidence_cleanup_queue where path=new.evidence and fenced_at is not null)
        or not exists(select 1 from storage.objects where bucket_id='submission-evidence' and name=new.evidence) then
        raise exception 'This image is unavailable. Upload a replacement.' using errcode='42501';
      end if;
    end if;
    if (new.evidence_type='link' and new.evidence ~* '(/storage/v1/|/submission-evidence/|%2fstorage%2f|%73ubmission)')
      or coalesce(new.proof_link,'') ~* '(/storage/v1/|/submission-evidence/|%2fstorage%2f|%73ubmission)' then
      raise exception 'Use the image upload field for RizLife evidence' using errcode='22023';
    end if;
  end if;
  if tg_op='DELETE' then return old; end if;
  return new;
end $$;
drop trigger if exists aa_academic_submission_guard on public.submissions;
create trigger aa_academic_submission_guard before insert or update of status on public.submissions for each row execute function public.guard_academic_write();
drop trigger if exists aa_academic_quest_guard on public.quests;
create trigger aa_academic_quest_guard before insert or update on public.quests for each row execute function public.guard_academic_write();
drop trigger if exists aa_academic_enrollment_guard on public.section_students;
create trigger aa_academic_enrollment_guard before insert or delete on public.section_students for each row execute function public.guard_academic_write();
drop trigger if exists aa_academic_request_guard on public.pending_student_requests;
create trigger aa_academic_request_guard before insert or update of status on public.pending_student_requests
  for each row when (new.status='pending') execute function public.guard_academic_write();
drop trigger if exists aa_academic_masterlist_guard on public.section_masterlists;
create trigger aa_academic_masterlist_guard before insert or update on public.section_masterlists
  for each row execute function public.guard_academic_write();

create or replace function public.guard_retired_profile()
returns trigger language plpgsql set search_path='' as $$
begin
  if old.retired_at is not null and (new.active or new.retired_at is distinct from old.retired_at) then
    raise exception 'This student account is retired' using errcode='42501';
  end if;
  return new;
end $$;
drop trigger if exists guard_retired_profile on public.profiles;
create trigger guard_retired_profile before update of active,retired_at on public.profiles
  for each row execute function public.guard_retired_profile();

create or replace function public.guard_archived_section_edit()
returns trigger language plpgsql security definer set search_path='' as $$
begin
  if old.archived_at is not null and new is distinct from old then
    raise exception 'Archived sections are read-only' using errcode='55000';
  end if;
  if new.term_id is not null and not exists(select 1 from public.academic_terms where id=new.term_id and label=new.academic_term) then
    raise exception 'Assign the academic term through lifecycle management' using errcode='55000';
  end if;
  return new;
end $$;
drop trigger if exists guard_archived_section_edit on public.sections;
create trigger guard_archived_section_edit before update on public.sections for each row execute function public.guard_archived_section_edit();

create or replace function public.clear_evidence_upload_reservation()
returns trigger language plpgsql security definer set search_path='' as $$
begin
  delete from public.evidence_cleanup_queue where path=new.evidence and fenced_at is null and source='orphan';
  return new;
end $$;
drop trigger if exists clear_evidence_upload_reservation on public.submissions;
create trigger clear_evidence_upload_reservation after insert on public.submissions for each row
  when (new.evidence_type='image') execute function public.clear_evidence_upload_reservation();

create or replace function public.academic_has_class_records(p_section bigint)
returns boolean language sql stable set search_path='' as $$
  select exists(select 1 from public.section_students where section_id=p_section)
    or exists(select 1 from public.pending_student_requests where section_id=p_section)
    or exists(select 1 from public.submissions a join public.quests q on q.id=a.quest_id where q.section_id=p_section)
    or exists(select 1 from public.review_events where section_id=p_section)
    or exists(select 1 from public.scholar_certificates where section_id=p_section)
    or exists(select 1 from public.section_masterlists where section_id=p_section)
    or exists(select 1 from public.academic_holds where section_id=p_section)
$$;

create or replace function public.academic_has_student_records(p_student uuid)
returns boolean language sql stable set search_path='' as $$
  select exists(select 1 from public.section_students where student_id=p_student)
    or exists(select 1 from public.pending_student_requests where student_id=p_student)
    or exists(select 1 from public.submissions where student_id=p_student)
    or exists(select 1 from public.review_events where student_id=p_student)
    or exists(select 1 from public.scholar_frame_unlocks where student_id=p_student)
    or exists(select 1 from public.scholar_badge_unlocks where student_id=p_student)
    or exists(select 1 from public.scholar_certificates where student_id=p_student)
    or exists(select 1 from public.academic_holds where student_id=p_student and released_at is null)
    or exists(select 1 from public.profiles where id=p_student and avatar_path is not null)
$$;

create or replace function public.guard_academic_delete()
returns trigger language plpgsql security definer set search_path='' as $$
begin
  if tg_table_name='sections' then
    if public.academic_has_class_records(old.id) then
      raise exception 'Archive this section to preserve academic records' using errcode='55000';
    end if;
  else
    perform 1 from public.profiles where id=old.id and role='student' for update;
    if found and public.academic_has_student_records(old.id) then
      raise exception 'Retire this student account to preserve academic records' using errcode='55000';
    end if;
  end if;
  return old;
end $$;
drop trigger if exists guard_academic_section_delete on public.sections;
create trigger guard_academic_section_delete before delete on public.sections for each row execute function public.guard_academic_delete();
drop trigger if exists guard_academic_auth_delete on auth.users;
create trigger guard_academic_auth_delete before delete on auth.users for each row execute function public.guard_academic_delete();

-- Safe for older deployed callers. They receive no paths to remove directly.
create or replace function public.lifecycle_delete_empty_class(p_actor uuid,p_section bigint)
returns jsonb language plpgsql security definer set search_path='' as $$
begin
  if not exists(select 1 from public.profiles where id=p_actor and role='teacher' and active) then
    raise exception 'Active faculty required' using errcode='42501';
  end if;
  perform 1 from public.sections where id=p_section and teacher_id=p_actor and active for update;
  if not found then raise exception 'Class not found' using errcode='P0002'; end if;
  delete from public.sections where id=p_section;
  insert into public.lifecycle_audit(actor,action,detail) values(p_actor,'empty_class_deleted',jsonb_build_object('section',p_section));
  return '[]'::jsonb;
end $$;
create or replace function public.delete_owned_class(p_actor uuid,p_section bigint)
returns jsonb language sql security definer set search_path='' as $$
  select public.lifecycle_delete_empty_class(p_actor,p_section)
$$;

create or replace function public.lifecycle_is_admin(p_actor uuid)
returns boolean language sql stable set search_path='' as $$
  select exists(select 1 from public.lifecycle_admins a join public.profiles p on p.id=a.id where a.id=p_actor and p.active and p.role='teacher')
$$;

create or replace function public.lifecycle_manage(p_actor uuid,p_action text,p_data jsonb default '{}')
returns jsonb language plpgsql security definer set search_path='' as $$
declare section bigint := (p_data->>'section')::bigint; target uuid := (p_data->>'student')::uuid;
  result jsonb; admin boolean := public.lifecycle_is_admin(p_actor); selected public.academic_terms;
  unresolved_dispatches integer;
begin
  if not admin and not(p_action in ('section','archive') and exists(
    select 1 from public.sections s join public.profiles p on p.id=s.teacher_id
    where s.id=section and p.id=p_actor and p.active and p.role='teacher')) then
    raise exception 'Lifecycle administrator or class owner required' using errcode='42501';
  end if;
  if p_action='section' then
    return (select jsonb_build_object('state',public.academic_section_state(s.id),'term',s.academic_term,
      'endsAt',t.ends_at,'graceEndsAt',t.ends_at+interval '168 hours','archivedAt',s.archived_at,
      'retentionReady',coalesce(s.archived_at is not null and r.enabled and now()>=greatest(t.ends_at+interval '168 hours',
        (case r.starts_at when 'term_end' then t.ends_at when 'grace_end' then t.ends_at+interval '168 hours' else s.archived_at end)
          +make_interval(days=>r.evidence_days)),false),
      'hasHolds',exists(select 1 from public.academic_holds h where h.section_id=s.id and h.released_at is null))
      from public.sections s left join public.academic_terms t on t.id=s.term_id cross join public.evidence_retention r where s.id=section);
  end if;
  if p_action='archive' then
    perform 1 from public.sections where id=section for update;
    if public.academic_section_state(section)='archived' then return jsonb_build_object('archived',true); end if;
    if public.academic_section_state(section) is distinct from 'completed' then
      raise exception 'Wait until the seven-day grace period ends' using errcode='55000';
    end if;
    if exists(select 1 from public.submissions a join public.quests q on q.id=a.quest_id
      where q.section_id=section and a.status='submitted' and not exists(
        select 1 from public.submissions later where later.student_id=a.student_id and later.quest_id=a.quest_id and later.id>a.id))
      or exists(select 1 from public.pending_student_requests where section_id=section and status='pending') then
      raise exception 'Resolve pending reviews and enrollments before archiving' using errcode='55000';
    end if;
    update public.sections set archived_at=now() where id=section;
    result:=jsonb_build_object('archived',true);
  elsif p_action in ('policy','hold','release','term','assign_term','retire_student') then
    perform pg_advisory_xact_lock(70352057);
    case p_action
      when 'policy' then
        update public.evidence_retention set starts_at=p_data->>'startEvent',evidence_days=(p_data->>'evidenceDays')::integer,
          orphan_days=(p_data->>'orphanDays')::integer,approval_reference=nullif(btrim(p_data->>'approvalReference'),''),
          enabled=coalesce((p_data->>'enabled')::boolean,false);
      when 'hold' then
        insert into public.academic_holds(section_id,student_id,reason) values(section,target,p_data->>'reason')
          returning jsonb_build_object('holdId',id) into result;
        select count(*) into unresolved_dispatches
        from public.evidence_cleanup_queue j
        where j.dispatch_started_at is not null and j.removed_at is null
          and (exists(select 1 from public.submissions a join public.quests q on q.id=a.quest_id
            where a.evidence_type='image' and a.evidence_removed_at is null and a.evidence=j.path
              and q.section_id=section and (target is null or a.student_id=target))
            or (j.source='orphan' and (split_part(j.path,'/',1)=target::text or
              (target is null and exists(select 1 from public.quests q where q.section_id=section and q.id::text=split_part(j.path,'/',2))))));
        result:=result||jsonb_build_object('unresolvedDispatches',unresolved_dispatches);
      when 'release' then
        update public.academic_holds set released_at=now() where id=(p_data->>'holdId')::bigint and released_at is null;
      when 'term' then
        insert into public.academic_terms(label,ends_at) values(btrim(p_data->>'label'),(p_data->>'endsAt')::timestamptz)
          returning jsonb_build_object('termId',id) into result;
      when 'assign_term' then
        select * into strict selected from public.academic_terms where id=(p_data->>'termId')::bigint;
        update public.sections set term_id=selected.id,academic_term=selected.label where id=section and archived_at is null
          and ((term_id is null and academic_term=selected.label) or (
            not exists(select 1 from public.scholar_section_awards where section_id=section and finalized_at is not null)
            and not exists(select 1 from public.scholar_certificates where section_id=section)));
        if not found then raise exception 'Archived or finalized section terms cannot be reassigned' using errcode='55000'; end if;
      when 'retire_student' then
        perform 1 from public.profiles where id=target and role='student' for update;
        if not found then
          if not exists(select 1 from auth.users where id=target) and exists(select 1 from public.lifecycle_audit
            where action='retire_student' and detail->>'student'=target::text and detail->>'canDeleteAuth'='true') then
            return jsonb_build_object('retired',true,'canDeleteAuth',true,'alreadyDeleted',true);
          end if;
          raise exception 'Student account not found' using errcode='P0002';
        end if;
        if exists(select 1 from public.submissions a where a.student_id=target and a.status='submitted' and not exists(
          select 1 from public.submissions later where later.student_id=a.student_id and later.quest_id=a.quest_id and later.id>a.id))
          or exists(select 1 from public.pending_student_requests where student_id=target and status='pending') then
          raise exception 'Resolve pending reviews and enrollment requests before retiring the account' using errcode='55000';
        end if;
        update public.profiles set active=false,retired_at=coalesce(retired_at,now()) where id=target and role='student';
        if not found then raise exception 'Student account not found' using errcode='P0002'; end if;
        result:=jsonb_build_object('retired',true,'canDeleteAuth',not public.academic_has_student_records(target));
    end case;
  else
    raise exception 'Unknown lifecycle action' using errcode='22023';
  end if;
  insert into public.lifecycle_audit(actor,action,detail) values(p_actor,p_action,p_data||coalesce(result,'{}'::jsonb));
  return coalesce(result,'{"ok":true}'::jsonb);
end $$;

-- Global checks use actual submission references, including historical attempts.
-- Any reference without independently established eligibility protects the file.
create or replace function public.evidence_cleanup_has_internal_links()
returns boolean language sql stable set search_path='' as $$
  select exists(select 1 from public.submissions a where
    (a.evidence_type in ('link','image') and a.evidence ~* '^https?://.*(/storage/v1/|/submission-evidence/|%2fstorage%2f|%73ubmission)')
    or coalesce(a.proof_link,'') ~* '^https?://.*(/storage/v1/|/submission-evidence/|%2fstorage%2f|%73ubmission)')
$$;

create or replace function public.evidence_cleanup_state(p_path text,p_created timestamptz,p_preview boolean default false)
returns text language plpgsql stable set search_path='' as $$
declare cfg public.evidence_retention; count_refs integer; all_eligible boolean;
begin
  select * into cfg from public.evidence_retention;
  if cfg.evidence_days is null or cfg.starts_at is null or (not p_preview and not cfg.enabled) then return 'policy_disabled'; end if;
  if p_path is null or p_path ~ '(^|/)[.]{1,2}(/|$)|[\\%]' then return 'unrecognized_path'; end if;
  select count(*),bool_and(coalesce(s.archived_at is not null and (a.status<>'submitted' or exists(
      select 1 from public.submissions later where later.student_id=a.student_id and later.quest_id=a.quest_id and later.id>a.id))
      and now()>=t.ends_at+interval '168 hours'
      and now()>= (case cfg.starts_at when 'term_end' then t.ends_at when 'grace_end' then t.ends_at+interval '168 hours' else s.archived_at end)
        +make_interval(days=>cfg.evidence_days)
      and not exists(select 1 from public.academic_holds h where h.section_id=s.id and h.released_at is null
        and (h.student_id is null or h.student_id=a.student_id)),false))
  into count_refs,all_eligible
  from public.submissions a left join public.quests q on q.id=a.quest_id left join public.sections s on s.id=q.section_id
  left join public.academic_terms t on t.id=s.term_id
  where a.evidence_type='image' and a.evidence_removed_at is null and a.evidence=p_path;
  if count_refs>0 then return case when all_eligible then 'retention' else 'protected_reference' end; end if;
  -- Only recognize the application's evidence namespace for orphan disposal.
  -- The format grants no authority to remove any referenced file.
  if p_path !~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}/[0-9]{1,19}/(sha256-[0-9a-f]{64}|[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}(-[0-9a-f]{64})?)[.](jpg|png|webp)$' then
    return 'unrecognized_path';
  end if;
  if exists(select 1 from public.academic_holds h where h.released_at is null and
      (h.student_id::text=split_part(p_path,'/',1) or (h.student_id is null and exists(
        select 1 from public.quests q where q.id::numeric=split_part(p_path,'/',2)::numeric and q.section_id=h.section_id)))) then
    return 'protected_hold';
  end if;
  if cfg.orphan_days is not null and p_created<=now()-make_interval(days=>cfg.orphan_days) then return 'orphan'; end if;
  return 'unconfirmed_orphan';
end $$;

create or replace function public.evidence_cleanup_inventory(p_actor uuid,p_after text default '',p_limit integer default 100)
returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
  if not public.lifecycle_is_admin(p_actor) then raise exception 'Lifecycle administrator required' using errcode='42501'; end if;
  return (with files as (
    select name,created_at,metadata from storage.objects where bucket_id='submission-evidence' and name>p_after
    order by name limit greatest(1,least(500,p_limit))
  ), links as (select public.evidence_cleanup_has_internal_links() as blocked), checked as (
    select f.name as path,case when f.metadata->>'size' ~ '^[0-9]{1,15}$' then (f.metadata->>'size')::bigint else 0 end as bytes,
      case when links.blocked then 'legacy_storage_links'
        when j.upload_until>now() then 'upload_in_progress'
        when j.removed_at is null and j.next_at>now() then 'scheduled'
        else public.evidence_cleanup_state(f.name,f.created_at,true) end as eligibility,
      coalesce(j.removed_at is not null,false) as reappeared, coalesce(j.attempts,0) as attempts, j.last_error,
      (select count(*) from public.submissions where evidence_type='image' and evidence_removed_at is null and evidence=f.name) as references
    from files f cross join links left join public.evidence_cleanup_queue j on j.path=f.name
  ) select jsonb_build_object('files',coalesce(jsonb_agg(to_jsonb(checked) order by path),'[]'), 'nextAfter',max(path),
    'eligibleBytes',coalesce(sum(bytes) filter(where eligibility in ('retention','orphan')),0),
    'eligibleFiles',count(*) filter(where eligibility in ('retention','orphan')),
    'protectedFiles',count(*) filter(where eligibility not in ('retention','orphan')),
    'totalBytes',(select coalesce(sum(case when metadata->>'size' ~ '^[0-9]{1,15}$' then (metadata->>'size')::bigint else 0 end),0)
      from storage.objects), 'policy',(select to_jsonb(r) from public.evidence_retention r)) from checked);
end $$;

create or replace function public.evidence_cleanup_claim(p_limit integer default 10)
returns table(path text,lease uuid) language plpgsql security definer set search_path='' as $$
#variable_conflict use_column
declare candidate record; disposition text; ticket uuid; claimed int:=0; cutoff timestamptz;
begin
  perform pg_advisory_xact_lock(70352057);
  if not exists(select 1 from public.evidence_retention where enabled) or public.evidence_cleanup_has_internal_links() then return; end if;
  for candidate in
    select name,created_at from (
      select o.name,o.created_at,j.fenced_at is not null as retry
      from storage.objects o left join public.evidence_cleanup_queue j on j.path=o.name
      where o.bucket_id='submission-evidence' and (j.removed_at is not null or coalesce(j.next_at,'-infinity')<=now())
      union all
      select j.path,null::timestamptz,true from public.evidence_cleanup_queue j
      where j.removed_at is null and j.fenced_at is not null and j.next_at<=now()
        and not exists(select 1 from storage.objects o where o.bucket_id='submission-evidence' and o.name=j.path)
    ) candidates order by retry desc,name
  loop
    -- Filter protected candidates before acquiring a path lock.
    disposition:=public.evidence_cleanup_state(candidate.name,candidate.created_at);
    if disposition not in ('retention','orphan','unconfirmed_orphan') then continue; end if;
    if disposition='unconfirmed_orphan' and not exists(select 1 from public.evidence_cleanup_queue j where j.path=candidate.name and j.fenced_at is not null and j.source='orphan' and candidate.created_at is null) then continue; end if;
    perform public.lifecycle_lock_path(candidate.name);
    disposition:=public.evidence_cleanup_state(candidate.name,candidate.created_at);
    if disposition not in ('retention','orphan','unconfirmed_orphan') then continue; end if;
    if disposition='unconfirmed_orphan' and not exists(select 1 from public.evidence_cleanup_queue j where j.path=candidate.name and j.fenced_at is not null and j.source='orphan' and candidate.created_at is null) then continue; end if;
    ticket:=gen_random_uuid(); cutoff:=now()+interval '5 minutes';
    insert into public.evidence_cleanup_queue as j(path,source,fenced_at,lease,next_at,attempts)
      values(candidate.name,case when disposition='retention' then 'retention' else 'orphan' end,now(),ticket,cutoff,1)
    on conflict(path) do update set fenced_at=coalesce(j.fenced_at,now()),lease=ticket,next_at=cutoff,attempts=j.attempts+1,
      removed_at=null,source=excluded.source
      where (j.removed_at is not null or j.next_at<=now()) and coalesce(j.upload_until,'-infinity')<=now();
    if found then
      path:=candidate.name; lease:=ticket; return next;
      claimed:=claimed+1;exit when claimed>=greatest(1,least(300,p_limit));
    end if;
  end loop;
end $$;

-- Final authorization and hold placement share the advisory lock. Record the
-- handoff before returning, so a subsequent hold can report unresolved risk.
create or replace function public.evidence_cleanup_authorize(p_jobs jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare jobs jsonb;
begin
  perform pg_advisory_xact_lock(70352057);
  if jsonb_typeof(p_jobs)<>'array' or jsonb_array_length(p_jobs)>300 then
    raise exception 'Invalid cleanup batch' using errcode='22023';
  end if;
  if not exists(select 1 from public.evidence_retention where enabled) or public.evidence_cleanup_has_internal_links() then return '[]'::jsonb; end if;
  with eligible as (
      select j.path,j.lease from jsonb_to_recordset(p_jobs) requested(path text,lease uuid)
      join public.evidence_cleanup_queue j on j.path=requested.path and j.lease=requested.lease
      left join storage.objects o on o.bucket_id='submission-evidence' and o.name=j.path
      cross join lateral (select public.evidence_cleanup_state(j.path,o.created_at) as eligibility) check_state
      where j.fenced_at is not null and j.removed_at is null and j.next_at>now()
        and j.authorized_lease is distinct from j.lease
        and (check_state.eligibility in ('retention','orphan') or (o.name is null and j.source='orphan' and check_state.eligibility='unconfirmed_orphan'))
    ), dispatched as (
      update public.evidence_cleanup_queue j set authorized_lease=e.lease,dispatch_started_at=clock_timestamp()
      from eligible e where j.path=e.path returning j.path,j.lease
    ) select coalesce(jsonb_agg(to_jsonb(dispatched) order by path),'[]') into jobs from dispatched;
  return jobs;
end $$;

create or replace function public.evidence_cleanup_finish_batch(p_jobs jsonb,p_error text default null)
returns integer language plpgsql security definer set search_path='' as $$
declare job record; removed integer:=0;
begin
  perform pg_advisory_xact_lock(70352057);
  if jsonb_typeof(p_jobs)<>'array' or jsonb_array_length(p_jobs)>300 then
    raise exception 'Invalid cleanup batch' using errcode='22023';
  end if;
  for job in select j.path,j.lease from jsonb_to_recordset(p_jobs) j(path text,lease uuid) order by j.path loop
    if public.evidence_cleanup_finish(job.path,job.lease,p_error) then removed:=removed+1; end if;
  end loop;
  return removed;
end $$;

create or replace function public.evidence_cleanup_finish(p_path text,p_lease uuid,p_error text default null)
returns boolean language plpgsql security definer set search_path='' as $$
declare job public.evidence_cleanup_queue;
begin
  perform public.lifecycle_lock_path(p_path);
  select * into job from public.evidence_cleanup_queue
    where path=p_path and lease=p_lease and authorized_lease=p_lease and removed_at is null for update;
  if not found then return false; end if;
  if exists(select 1 from storage.objects where bucket_id='submission-evidence' and name=p_path) then
    p_error:=coalesce(p_error,'Object is still present');
  else
    p_error:=null;
  end if;
  if p_error is null then
    update public.submissions set evidence_removed_at=now() where evidence_type='image' and evidence=p_path and evidence_removed_at is null;
    update public.evidence_cleanup_queue set removed_at=now(),lease=null,last_error=null where path=p_path;
  else
    update public.evidence_cleanup_queue set lease=null,last_error=left(p_error,100),
      next_at=now()+make_interval(mins=>least(1440,5*(2^least(job.attempts,8))::int)) where path=p_path;
  end if;
  insert into public.lifecycle_audit(action,detail) values(case when p_error is null then 'evidence_removed' else 'evidence_retry' end,
    jsonb_build_object('path',p_path,'attempt',job.attempts,'source',job.source));
  return p_error is null;
end $$;

do $$ declare signature text; begin
  foreach signature in array array['academic_section_state(bigint)','lifecycle_lock_path(text)','evidence_reserve_upload(text)',
    'guard_academic_write()','guard_archived_section_edit()','guard_retired_profile()','clear_evidence_upload_reservation()',
    'academic_has_class_records(bigint)','academic_has_student_records(uuid)','guard_academic_delete()',
    'delete_owned_class(uuid,bigint)','lifecycle_delete_empty_class(uuid,bigint)','lifecycle_is_admin(uuid)','lifecycle_manage(uuid,text,jsonb)',
    'evidence_cleanup_state(text,timestamptz,boolean)','evidence_cleanup_has_internal_links()','evidence_cleanup_inventory(uuid,text,integer)',
    'evidence_cleanup_claim(integer)','evidence_cleanup_authorize(jsonb)','evidence_cleanup_finish(text,uuid,text)','evidence_cleanup_finish_batch(jsonb,text)'] loop
    execute 'revoke all on function public.'||signature||' from public,anon,authenticated';
  end loop;
end $$;
grant execute on function public.delete_owned_class(uuid,bigint),public.lifecycle_delete_empty_class(uuid,bigint),public.lifecycle_manage(uuid,text,jsonb),
  public.evidence_reserve_upload(text),public.evidence_cleanup_inventory(uuid,text,integer),
  public.evidence_cleanup_claim(integer),public.evidence_cleanup_authorize(jsonb),public.evidence_cleanup_finish_batch(jsonb,text) to service_role;
notify pgrst,'reload schema';
commit;
