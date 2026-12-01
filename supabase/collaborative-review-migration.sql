-- Apply after existing RizLife migrations. No existing records are removed.
begin;

alter table public.quests add column if not exists draft boolean not null default false;
alter table public.quests drop constraint if exists quests_draft_unpublished;
alter table public.quests add constraint quests_draft_unpublished check (not draft or not active);
alter table public.sections add column if not exists academic_term text not null default '';
alter table public.sections drop constraint if exists sections_academic_term_length;
alter table public.sections add constraint sections_academic_term_length check (char_length(academic_term)<=100);
alter table public.sections drop constraint if exists sections_teacher_id_name_key;
create unique index if not exists sections_teacher_term_name_unique on public.sections(teacher_id,academic_term,name);

create table if not exists public.section_reviewers (
  section_id bigint not null references public.sections(id) on delete cascade,
  teacher_id uuid not null references public.profiles(id) on delete cascade,
  granted_by uuid not null references public.profiles(id),
  created_at timestamptz not null default now(),
  primary key (section_id, teacher_id)
);
create index if not exists section_reviewers_teacher_idx on public.section_reviewers(teacher_id, section_id);

create table if not exists public.review_events (
  id bigint generated always as identity primary key,
  submission_id bigint not null unique,
  section_id bigint not null,
  student_id uuid not null,
  quest_id bigint not null,
  reviewer_id uuid not null,
  owner_id uuid not null,
  reviewer_name text not null,
  student_name text not null,
  section_name text not null,
  quest_title text not null,
  decision text not null check (decision in ('verified','rejected')),
  remarks text not null,
  occurred_at timestamptz not null default now()
);
-- Snapshot identifiers deliberately have no cascading FKs: deleting a class or
-- account must not erase its decision history.
create index if not exists review_events_section_idx on public.review_events(section_id, id desc);
-- Preserve available pre-migration decisions without inventing missing attribution.
insert into public.review_events(submission_id,section_id,student_id,quest_id,reviewer_id,owner_id,
  reviewer_name,student_name,section_name,quest_title,decision,remarks,occurred_at)
select sub.id,q.section_id,sub.student_id,q.id,sub.reviewed_by,s.teacher_id,
  faculty.name,student.name,s.name,q.title,sub.status,coalesce(sub.feedback,''),sub.reviewed_at
from public.submissions sub join public.quests q on q.id=sub.quest_id
join public.sections s on s.id=q.section_id
join public.profiles faculty on faculty.id=sub.reviewed_by
join public.profiles student on student.id=sub.student_id
where sub.status in ('verified','rejected') and sub.reviewed_at is not null
on conflict (submission_id) do nothing;
create table if not exists public.faculty_notifications (
  id bigint generated always as identity primary key,
  recipient_id uuid not null references public.profiles(id) on delete cascade,
  event_id bigint not null unique references public.review_events(id),
  read_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists faculty_notifications_recipient_idx on public.faculty_notifications(recipient_id, id desc);

alter table public.section_reviewers enable row level security;
alter table public.review_events enable row level security;
alter table public.faculty_notifications enable row level security;
revoke all on public.section_reviewers, public.review_events, public.faculty_notifications from public, anon, authenticated;
grant select, insert, delete on public.section_reviewers to service_role;
grant select, insert on public.review_events to service_role;
grant select, insert, update on public.faculty_notifications to service_role;
grant usage, select on all sequences in schema public to service_role;

create or replace function public.can_review_section(target_section_id bigint)
returns boolean language sql security definer stable set search_path = '' as $$
  select public.is_teacher() and exists (
    select 1 from public.sections s where s.id = target_section_id and s.active
    and (s.teacher_id = auth.uid() or exists (
      select 1 from public.section_reviewers r where r.section_id = s.id and r.teacher_id = auth.uid()
    ))
  );
$$;
revoke all on function public.can_review_section(bigint) from public;
grant execute on function public.can_review_section(bigint) to authenticated;
-- Shared faculty receive read/review access, never management privileges.
drop policy if exists "reviewers read sections" on public.sections;
drop policy if exists "reviewers read enrollments" on public.section_students;
drop policy if exists "reviewers read quests" on public.quests;
drop policy if exists "reviewers read submissions" on public.submissions;
create policy "reviewers read sections" on public.sections for select to authenticated using (public.can_review_section(id));
create policy "reviewers read enrollments" on public.section_students for select to authenticated using (public.can_review_section(section_id));
create policy "reviewers read quests" on public.quests for select to authenticated using (public.can_review_section(section_id));
create policy "reviewers read submissions" on public.submissions for select to authenticated using (
  exists (select 1 from public.quests q where q.id = submissions.quest_id and public.can_review_section(q.section_id))
);

-- Serialize attempts for each student/quest, including direct authenticated inserts.
create or replace function public.guard_submission_attempt()
returns trigger language plpgsql security definer set search_path = '' as $$
declare previous_status text;
begin
  perform pg_advisory_xact_lock(hashtextextended(new.student_id::text || ':' || new.quest_id::text, 0));
  if not exists (select 1 from public.profiles where id = new.student_id and role = 'student' and active)
    or not exists (select 1 from public.quests q join public.section_students e on e.section_id = q.section_id
      join public.sections s on s.id = q.section_id
      where q.id = new.quest_id and q.active and s.active and e.student_id = new.student_id)
    then raise exception using errcode = '42501', message = 'Active enrollment and published quest required.'; end if;
  select status into previous_status from public.submissions
    where student_id = new.student_id and quest_id = new.quest_id order by id desc limit 1;
  if previous_status in ('submitted','verified') then
    raise exception using errcode = '23505', message = 'This quest already has pending or completed work.';
  end if;
  -- Allocate after acquiring the pair lock. A request can obtain its default
  -- identity before waiting, so that default alone does not order attempts.
  -- Reassignment also prevents direct clients from forging a latest-attempt ID.
  new.id := nextval(pg_get_serial_sequence('public.submissions','id'));
  return new;
end;
$$;
revoke all on function public.guard_submission_attempt() from public;
drop trigger if exists submissions_guard_attempt on public.submissions;
create trigger submissions_guard_attempt before insert on public.submissions for each row execute function public.guard_submission_attempt();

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
  if class.teacher_id <> p_actor then
    perform 1 from public.section_reviewers where section_id = p_section and teacher_id = p_actor for share;
    if not found then raise exception using errcode = '42501', message = 'Review access denied.'; end if;
  end if;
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
-- Only the trusted HTTP server can supply an actor; browsers cannot impersonate one.
revoke all on function public.review_submission(uuid,bigint,bigint,text,text) from public, anon, authenticated;
grant execute on function public.review_submission(uuid,bigint,bigint,text,text) to service_role;
commit;
