begin;

-- Additive. The first release recognizes only the read capability.
create table if not exists public.staff_administration_grants (
  profile_id uuid not null references public.profiles(id) on delete cascade,
  capability text not null check (capability = 'workspace.read'),
  granted_at timestamptz not null default now(),
  primary key (profile_id, capability)
);
alter table public.staff_administration_grants enable row level security;
revoke all on public.staff_administration_grants from public, anon, authenticated, service_role;

create or replace function public.staff_administration_allowed(p_actor uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.staff_administration_grants g
    join public.profiles p on p.id = g.profile_id
    where g.profile_id = p_actor and g.capability = 'workspace.read'
      and p.role = 'teacher' and p.active
  );
$$;

create or replace function public.staff_administration_read(p_actor uuid, p_view text, p_page integer)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  page_size constant integer := 25;
  first_row integer;
  result jsonb;
  entries jsonb;
  more boolean;
  archived_count bigint;
  active_count bigint;
  verified_count bigint;
  certificate_count bigint;
  storage_summary jsonb;
  lifecycle_ready boolean := to_regclass('public.academic_terms') is not null
    and to_regclass('public.evidence_retention') is not null
    and to_regclass('public.evidence_cleanup_queue') is not null;
begin
  if not public.staff_administration_allowed(p_actor) then
    raise exception 'Administration access is required.' using errcode = '42501';
  end if;
  if p_page is null or p_page not between 1 and 1000 or p_view is null then
    raise exception 'Invalid administration page.' using errcode = '22023';
  end if;
  first_row := (p_page - 1) * page_size;

  case p_view
    when 'overview' then
      if lifecycle_ready then
        select count(*) into archived_count from public.sections where archived_at is not null;
        select count(*) into active_count from public.sections s
        left join public.academic_terms t on t.id = s.term_id
        where s.active and s.archived_at is null and (t.ends_at is null or t.ends_at + interval '168 hours' > now());
      else
        select count(*) into active_count from public.sections where active;
      end if;
      if to_regclass('public.faculty_latest_attempts') is not null then
        select count(*) into verified_count
        from public.faculty_latest_attempts a join public.quests q on q.id = a.quest_id
        join public.section_students m on m.section_id = q.section_id and m.student_id = a.student_id
        where a.status = 'verified';
      end if;
      if to_regclass('public.scholar_certificates') is not null then
        select count(*) into certificate_count from public.scholar_certificates;
      end if;
      return jsonb_build_object(
        'students', (select count(*) from public.profiles where role = 'student'),
        'faculty', (select count(*) from public.profiles where role = 'teacher' and active),
        'activeSections', active_count,
        'archivedSections', archived_count,
        'pendingRequests', (select count(*) from public.pending_student_requests where status = 'pending'),
        'verifiedQuests', verified_count, 'issuedCertificates', certificate_count
      );

    when 'faculty', 'students' then
      select coalesce(jsonb_agg(row_data order by name, id) filter (where n <= page_size), '[]'), count(*) > page_size
      into entries, more
      from (
        select id, name, row_number() over(order by name, id) n,
          jsonb_build_object('name', name, 'status',
            case when to_jsonb(p)->>'retired_at' is not null then 'Retired'
                 when active then 'Active' else 'Inactive' end) row_data
        from (
          select p.* from public.profiles p
          where p.role = case when p_view = 'faculty' then 'teacher' else 'student' end
          order by p.name, p.id offset first_row limit page_size + 1
        ) p
      ) rows;

    when 'classes' then
      if not lifecycle_ready then return jsonb_build_object('available', false); end if;
      select coalesce(jsonb_agg(row_data order by name, id) filter (where n <= page_size), '[]'), count(*) > page_size
      into entries, more
      from (
        select s.name, s.id, row_number() over(order by s.name, s.id) n,
          jsonb_build_object('name', s.name, 'faculty', p.name, 'term', nullif(s.academic_term, ''),
            'status', public.academic_section_state(s.id)) row_data
        from (
          select * from public.sections order by name, id offset first_row limit page_size + 1
        ) s left join public.profiles p on p.id = s.teacher_id
      ) rows;

    when 'terms' then
      if not lifecycle_ready then return jsonb_build_object('available', false); end if;
      select coalesce(jsonb_agg(row_data order by ends_at desc, id desc) filter (where n <= page_size), '[]'), count(*) > page_size
      into entries, more
      from (
        select id, ends_at, row_number() over(order by ends_at desc, id desc) n,
          jsonb_build_object('name', label, 'endsAt', ends_at,
            'sections', (select count(*) from public.sections s where s.term_id = t.id)) row_data
        from (
          select * from public.academic_terms order by ends_at desc, id desc offset first_row limit page_size + 1
        ) t
      ) rows;

    when 'storage' then
      if to_regclass('storage.objects') is not null then
        select jsonb_build_object('bytes', coalesce(sum((metadata->>'size')::numeric) filter (
          where metadata->>'size' ~ '^[0-9]{1,15}$'), 0), 'objects', count(*),
          'unknownSizes', count(*) filter (where coalesce(metadata->>'size' ~ '^[0-9]{1,15}$', false) = false))
        into storage_summary from storage.objects;
      end if;
      result := jsonb_build_object('storage', storage_summary);
      if lifecycle_ready then
        result := result || jsonb_build_object(
          'policy', (select jsonb_build_object('enabled', enabled, 'startsAt', starts_at,
            'evidenceDays', evidence_days, 'orphanDays', orphan_days) from public.evidence_retention),
          'cleanup', (select jsonb_build_object(
            'queued', count(*) filter (where fenced_at is not null and removed_at is null),
            'removed', count(*) filter (where removed_at is not null),
            'unresolved', count(*) filter (where dispatch_started_at is not null and removed_at is null))
            from public.evidence_cleanup_queue)
        );
      end if;
      return result;

    when 'audit' then
      if to_regclass('public.lifecycle_audit') is null
        or to_regclass('public.enrollment_audit') is null
        or to_regclass('public.scholar_catalog_audit') is null then
        return jsonb_build_object('available', false);
      end if;
      select coalesce(jsonb_agg(jsonb_build_object('area', area, 'action', action, 'at', occurred_at)
          order by occurred_at desc, area, id desc) filter (where n <= first_row + page_size), '[]'), count(*) > page_size
      into entries, more
      from (
        select *, row_number() over(order by occurred_at desc, area, id desc) n
        from (
          (select 'Lifecycle' area, recorded_at occurred_at, id, action from public.lifecycle_audit
            order by recorded_at desc, id desc limit first_row + page_size + 1)
          union all
          (select 'Enrollment', created_at, id, action from public.enrollment_audit
            order by created_at desc, id desc limit first_row + page_size + 1)
          union all
          (select 'Rewards', changed_at, id, action from public.scholar_catalog_audit
            order by changed_at desc, id desc limit first_row + page_size + 1)
        ) events
        order by occurred_at desc, area, id desc offset first_row limit page_size + 1
      ) rows;

    else raise exception 'Unknown administration view.' using errcode = '22023';
  end case;
  return jsonb_build_object('rows', entries, 'page', p_page, 'hasMore', more and p_page < 1000);
end;
$$;

revoke all on function public.staff_administration_allowed(uuid),
  public.staff_administration_read(uuid, text, integer) from public, anon, authenticated;
grant execute on function public.staff_administration_allowed(uuid),
  public.staff_administration_read(uuid, text, integer) to service_role;
notify pgrst, 'reload schema';
commit;
