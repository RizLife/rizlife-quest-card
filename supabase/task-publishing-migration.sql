-- Apply in staging first. Existing quests and attempts retain legacy behavior.
begin;
alter table public.quests add column if not exists evidence_policy jsonb;
alter table public.quests add column if not exists publication_id uuid;
alter table public.submissions add column if not exists proof_link text;
create or replace function public.valid_evidence_policy(p jsonb) returns boolean language sql immutable set search_path='' as $$
 select p is null or coalesce(jsonb_typeof(p)='object' and jsonb_typeof(p->'types')='array'
 and p->'types' in ('["link"]'::jsonb,'["image"]'::jsonb,'["image","link"]'::jsonb,'["link","image"]'::jsonb)
 and p->>'mode' in ('either','both') and (p->>'mode'<>'both' or p->'types' in ('["image","link"]'::jsonb,'["link","image"]'::jsonb))
 and char_length(coalesce(p->>'instructions',''))<=1000,false);
$$;
alter table public.quests drop constraint if exists quests_evidence_policy_valid;
alter table public.quests add constraint quests_evidence_policy_valid check(public.valid_evidence_policy(evidence_policy));
create table if not exists public.task_publications(
 id uuid primary key, actor uuid not null references public.profiles(id), definition jsonb not null,
 sections bigint[] not null, created_at timestamptz not null default now()
);
alter table public.task_publications enable row level security;
revoke all on public.task_publications from public,anon,authenticated;
grant select,insert on public.task_publications to service_role;
alter table public.quests drop constraint if exists quests_publication_fk;
alter table public.quests add constraint quests_publication_fk foreign key(publication_id) references public.task_publications(id);
create unique index if not exists quests_publication_section_unique on public.quests(publication_id,section_id) where publication_id is not null;
create or replace function public.guard_task_assignment() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if new.publication_id is not null and not exists(select 1 from public.task_publications p where p.id=new.publication_id and p.actor=new.created_by and new.section_id=any(p.sections)) then
  raise exception using errcode='42501',message='Assignment does not belong to this publication';end if;
 return new;
end;$$;
revoke all on function public.guard_task_assignment() from public,anon,authenticated;
drop trigger if exists quest_publication_assignment on public.quests;
create trigger quest_publication_assignment before insert or update of publication_id,section_id,created_by on public.quests for each row execute function public.guard_task_assignment();
create or replace function public.publish_task(p_actor uuid,p_request uuid,p_sections bigint[],p_definition jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare saved public.task_publications; sid bigint; result jsonb;
begin
 if not exists(select 1 from public.profiles where id=p_actor and role='teacher' and active) then raise exception using errcode='42501',message='Active faculty required'; end if;
 if cardinality(p_sections)<1 or cardinality(p_sections)>100 or cardinality(p_sections)<>(select count(distinct x) from unnest(p_sections)x) then raise exception using errcode='22023',message='Choose distinct classes'; end if;
 perform pg_advisory_xact_lock(hashtextextended(p_request::text,0));
 foreach sid in array p_sections loop
  perform 1 from public.sections where id=sid and teacher_id=p_actor and active for share;
  if not found then raise exception using errcode='42501',message='Only owned active classes may receive tasks';end if;
 end loop;
 select * into saved from public.task_publications where id=p_request;
 if found then
  if saved.actor<>p_actor or saved.definition<>p_definition or saved.sections<>p_sections then raise exception using errcode='22023',message='Publishing request changed';end if;
 else
  foreach sid in array p_sections loop
   perform 1 from public.sections where id=sid and teacher_id=p_actor and active for share;
   if not found then raise exception using errcode='42501',message='Only owned active classes may receive tasks';end if;
  end loop;
  insert into public.task_publications(id,actor,definition,sections) values(p_request,p_actor,p_definition,p_sections);
  insert into public.quests(section_id,created_by,publication_id,quest_slot,title,description,requirement,draft,active,evidence_policy)
   select target.section_id,p_actor,p_request,(p_definition->>'quest_slot')::int,p_definition->>'title',p_definition->>'description',p_definition->>'requirement',
    (p_definition->>'draft')::boolean,not (p_definition->>'draft')::boolean,p_definition->'evidence_policy' from unnest(p_sections) as target(section_id);
 end if;
 select jsonb_agg(to_jsonb(q) order by q.section_id) into result from public.quests q where publication_id=p_request and created_by=p_actor and section_id=any(p_sections);
 return result;
end;$$;
revoke all on function public.publish_task(uuid,uuid,bigint[],jsonb) from public,anon,authenticated;
grant execute on function public.publish_task(uuid,uuid,bigint[],jsonb) to service_role;
create or replace function public.guard_quest_evidence() returns trigger language plpgsql security definer set search_path='' as $$
declare policy jsonb; has_link boolean; has_image boolean;
begin
 if new.proof_link is not null and new.proof_link !~* '^https?://[^[:space:]]+$' then raise exception using errcode='22023',message='A valid proof URL is required';end if;
 select evidence_policy into policy from public.quests where id=new.quest_id;
 if policy is null then return new;end if;
 has_link:=new.evidence_type='link' or nullif(new.proof_link,'') is not null;
 has_image:=new.evidence_type='image';
 if new.evidence_type='text' or (has_link and not (policy->'types' ? 'link')) or (has_image and not (policy->'types' ? 'image'))
  or (policy->>'mode'='both' and not(has_link and has_image)) then raise exception using errcode='22023',message='Evidence does not meet task requirements';end if;
 if has_link and coalesce(case when new.evidence_type='link' then new.evidence else new.proof_link end,'')!~* '^https?://[^[:space:]]+$' then raise exception using errcode='22023',message='A valid proof URL is required';end if;
 if has_image and left(new.evidence,length(new.student_id::text||'/'||new.quest_id||'/'))<>new.student_id::text||'/'||new.quest_id||'/' then raise exception using errcode='42501',message='Evidence path must belong to this student and quest';end if;
 return new;
end;$$;
revoke all on function public.guard_quest_evidence() from public,anon,authenticated;
drop trigger if exists submission_evidence_policy on public.submissions;
create trigger submission_evidence_policy before insert on public.submissions for each row execute function public.guard_quest_evidence();
commit;
