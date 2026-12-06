-- Phase 0/1. Apply AFTER student-microsoft-auth-migration.sql. No account,
-- enrollment, evidence, quest, reward or certificate records are removed.
begin;
alter table public.pending_student_requests drop constraint if exists pending_student_requests_student_id_key;
alter table public.pending_student_requests drop constraint if exists pending_student_requests_email_key;
create unique index if not exists enrollment_request_section_student_idx on public.pending_student_requests(section_id,student_id);
create index if not exists enrollment_request_student_status_idx on public.pending_student_requests(student_id,status,created_at desc);
alter table public.pending_student_requests add column if not exists updated_at timestamptz not null default now();

create table if not exists public.section_masterlists (
  section_id bigint primary key references public.sections(id) on delete cascade,
  revision bigint not null default 0,
  imported_by uuid references public.profiles(id), imported_at timestamptz,
  source_digest text, record_count integer not null default 0
);
create table if not exists public.section_masterlist_entries (
  section_id bigint not null references public.section_masterlists(section_id) on delete cascade,
  email text not null check(email=lower(btrim(email)) and email ~ '^[^@[:space:]]+@student[.]apc[.]edu[.]ph$'),
  name text check(char_length(name)<=150), student_number text check(char_length(student_number)<=100),
  primary key(section_id,email)
);
create table if not exists public.enrollment_operations (
  actor uuid not null references public.profiles(id), request_key uuid not null,
  section_id bigint not null references public.sections(id) on delete cascade,
  fingerprint jsonb not null, result jsonb not null, created_at timestamptz not null default now(),
  primary key(actor,request_key)
);
create table if not exists public.enrollment_audit (
  id bigint generated always as identity primary key,
  section_id bigint references public.sections(id) on delete set null, section_name text not null,
  actor uuid not null, student_id uuid, action text not null, detail jsonb not null default '{}',
  created_at timestamptz not null default now()
);
create index if not exists enrollment_audit_section_idx on public.enrollment_audit(section_id,id desc);
do $$ declare tbl text; begin
  foreach tbl in array array['section_masterlists','section_masterlist_entries','enrollment_operations','enrollment_audit'] loop
    execute format('alter table public.%I enable row level security',tbl);
    execute format('revoke all on public.%I from public,anon,authenticated',tbl);
    execute format('grant all on public.%I to service_role',tbl);
  end loop;
end $$;
grant usage,select on sequence public.enrollment_audit_id_seq to service_role;
create or replace function public.enrollment_request_audit()
returns trigger language plpgsql security definer set search_path='' as $$
begin
 if tg_op='INSERT' or (new.status='pending' and old.status<>'pending') then
   insert into public.enrollment_audit(section_id,section_name,actor,student_id,action,detail)
   select new.section_id,s.name,new.student_id,new.student_id,'requested',jsonb_build_object('request',new.id)
   from public.sections s where s.id=new.section_id;
 end if;
 return new;
end $$;
revoke all on function public.enrollment_request_audit() from public,anon,authenticated;
drop trigger if exists enrollment_request_audit on public.pending_student_requests;
create trigger enrollment_request_audit after insert or update of status on public.pending_student_requests for each row execute function public.enrollment_request_audit();

-- Uses authenticated provider records, never request.email or editable metadata.
create or replace function public.enrollment_verified_email(p_student uuid)
returns text language sql stable security definer set search_path='' as $$
 select lower(btrim(u.email)) from auth.users u
 join public.student_microsoft_identities bound on bound.user_id=u.id
 where u.id=p_student and u.email_confirmed_at is not null
 and (select count(*) from auth.identities i where i.user_id=u.id and i.provider='azure')=1
 and exists(select 1 from auth.identities i where i.user_id=u.id and i.provider='azure'
   and public.rizlife_verified_microsoft_identity(i.identity_data,u.email)
   and lower(i.identity_data#>>'{custom_claims,tid}')=bound.tenant_id::text
   and lower(i.identity_data#>>'{custom_claims,oid}')=bound.subject_id::text);
$$;
create or replace function public.enrollment_match(p_section bigint,p_student uuid)
returns text language plpgsql stable security definer set search_path='' as $$
declare address text; profile public.profiles%rowtype; entry public.section_masterlist_entries%rowtype; source_names text[]; profile_names text[];
begin
 select * into profile from public.profiles where id=p_student and role='student';
 if profile.id is null then return 'account_conflict'; end if;
 if exists(select 1 from public.section_students where section_id=p_section and student_id=p_student) then return 'already_enrolled'; end if;
 address:=public.enrollment_verified_email(p_student);
 if address is null then return 'identity_unverified'; end if;
 if not exists(select 1 from public.section_masterlists where section_id=p_section and revision>0) then return 'missing_masterlist'; end if;
 select * into entry from public.section_masterlist_entries where section_id=p_section and email=address;
 if not found then return 'not_in_masterlist'; end if;
 if exists(select 1 from auth.users where id<>p_student and lower(btrim(email))=address) then return 'account_conflict'; end if;
 if nullif(entry.student_number,'') is not null and nullif(profile.student_number,'') is not null
   and lower(btrim(entry.student_number))<>lower(btrim(profile.student_number)) then return 'identity_discrepancy'; end if;
 -- Name order, punctuation and omitted middle initials are supporting details.
 -- Different substantive names still require an individual verification note.
 select array_agg(token order by token) into source_names from regexp_split_to_table(regexp_replace(lower(coalesce(entry.name,'')),'[[:punct:]]',' ','g'),'[[:space:]]+') token where char_length(token)>1;
 select array_agg(token order by token) into profile_names from regexp_split_to_table(regexp_replace(lower(profile.name),'[[:punct:]]',' ','g'),'[[:space:]]+') token where char_length(token)>1;
 if cardinality(source_names)>=2 and cardinality(profile_names)>=2 and not(source_names @> profile_names or profile_names @> source_names) then return 'identity_discrepancy'; end if;
 return 'eligible';
end $$;

create or replace function public.enrollment_workspace(p_actor uuid,p_section bigint,p_kind text default 'requests',p_offset integer default 0,p_limit integer default 50,p_search text default '')
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare result jsonb; totals jsonb; revision bigint;
begin
 if not exists(select 1 from public.sections s join public.profiles p on p.id=s.teacher_id
   where s.id=p_section and s.teacher_id=p_actor and s.active and p.active and p.role='teacher') then
   raise exception 'Only the active class owner can manage enrollment.' using errcode='42501'; end if;
 if p_kind not in ('requests','masterlist') or p_offset<0 or p_limit not between 1 and 100 or char_length(p_search)>150 then
   raise exception 'Invalid enrollment page.' using errcode='22023'; end if;
 select coalesce((select m.revision from public.section_masterlists m where section_id=p_section),0) into revision;
 select jsonb_build_object('pending',count(*) filter(where status='pending'),'approved',count(*) filter(where status='approved'),
 'rejected',count(*) filter(where status='rejected'),'masterlist',(select count(*) from public.section_masterlist_entries where section_id=p_section))
 into totals from public.pending_student_requests where section_id=p_section;
 if p_kind='masterlist' then
   select jsonb_build_object('rows',coalesce(jsonb_agg(to_jsonb(r)),'[]'::jsonb),
   'total',(select count(*) from public.section_masterlist_entries where section_id=p_section and (p_search='' or position(lower(p_search) in lower(email||' '||coalesce(name,'')||' '||coalesce(student_number,'')))>0)))
   into result from (select email,name,student_number from public.section_masterlist_entries where section_id=p_section
   and (p_search='' or position(lower(p_search) in lower(email||' '||coalesce(name,'')||' '||coalesce(student_number,'')))>0)
   order by email offset p_offset limit p_limit) r;
 else
   select jsonb_build_object('rows',coalesce(jsonb_agg(to_jsonb(r)),'[]'::jsonb),
   'total',(select count(*) from public.pending_student_requests where section_id=p_section and status='pending'
   and (p_search='' or position(lower(p_search) in lower(name||' '||email||' '||student_number))>0))) into result
   from (select q.id,q.student_id,p.name,p.student_number,public.enrollment_verified_email(q.student_id) email,q.created_at,
   public.enrollment_match(p_section,q.student_id) eligibility from public.pending_student_requests q join public.profiles p on p.id=q.student_id
   where q.section_id=p_section and q.status='pending' and (p_search='' or position(lower(p_search) in lower(q.name||' '||q.email||' '||q.student_number))>0)
   order by q.created_at,q.id offset p_offset limit p_limit) r;
 end if;
 return result||jsonb_build_object('revision',revision,'counts',totals);
end $$;

create or replace function public.enrollment_import(p_actor uuid,p_section bigint,p_rows jsonb,p_revision bigint,p_key uuid,p_digest text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare section public.sections%rowtype; old public.enrollment_operations%rowtype; fingerprint jsonb; result jsonb; rev bigint;
begin
 select * into section from public.sections where id=p_section and teacher_id=p_actor and active for update;
 if not found or not exists(select 1 from public.profiles where id=p_actor and active and role='teacher') then
 raise exception 'Only the active class owner can import a masterlist.' using errcode='42501'; end if;
 fingerprint:=jsonb_build_object('action','import','revision',p_revision,'digest',p_digest,'rows',md5(p_rows::text));
 select * into old from public.enrollment_operations where actor=p_actor and request_key=p_key;
 if found then
   if old.section_id<>p_section or old.fingerprint<>fingerprint then raise exception 'Request key already used.' using errcode='22023'; end if;
   return old.result;
 end if;
 if p_key is null or p_digest !~ '^[a-f0-9]{64}$' or jsonb_typeof(p_rows)<>'array' or jsonb_array_length(p_rows) not between 1 and 5000 then
   raise exception 'Import between 1 and 5000 valid institutional emails.' using errcode='22023'; end if;
 insert into public.section_masterlists(section_id) values(p_section) on conflict do nothing;
 select revision into rev from public.section_masterlists where section_id=p_section;
 if rev<>p_revision then raise exception 'The masterlist changed. Preview the import again.' using errcode='40001'; end if;
 -- Replaces the current matching list only. Memberships and academic history are untouched.
 delete from public.section_masterlist_entries where section_id=p_section;
 insert into public.section_masterlist_entries(section_id,email,name,student_number)
 select p_section,r.email,nullif(r.name,''),nullif(r.student_number,'') from jsonb_to_recordset(p_rows) r(email text,name text,student_number text);
 update public.section_masterlists set revision=rev+1, imported_by=p_actor, imported_at=now(),source_digest=p_digest,record_count=jsonb_array_length(p_rows) where section_id=p_section;
 insert into public.enrollment_audit(section_id,section_name,actor,action,detail)
 values(p_section,section.name,p_actor,'masterlist_imported',jsonb_build_object('revision',rev+1,'count',jsonb_array_length(p_rows),'digest',p_digest));
 result:=jsonb_build_object('ok',true,'revision',rev+1,'count',jsonb_array_length(p_rows));
 insert into public.enrollment_operations(actor,request_key,section_id,fingerprint,result) values(p_actor,p_key,p_section,fingerprint,result);
 return result;
end $$;

create or replace function public.enrollment_decide(p_actor uuid,p_section bigint,p_ids bigint[],p_decision text,p_revision bigint,p_key uuid,p_reason text default '')
returns jsonb language plpgsql security definer set search_path='' as $$
declare section public.sections%rowtype; old public.enrollment_operations%rowtype; fingerprint jsonb; result jsonb; request public.pending_student_requests%rowtype; reason text; n integer:=0;
begin
 select * into section from public.sections where id=p_section and teacher_id=p_actor and active for update;
 if not found or not exists(select 1 from public.profiles where id=p_actor and active and role='teacher') then
 raise exception 'Only the active class owner can decide enrollment.' using errcode='42501'; end if;
 fingerprint:=jsonb_build_object('action',p_decision,'ids',p_ids,'revision',p_revision,'reason',p_reason);
 select * into old from public.enrollment_operations where actor=p_actor and request_key=p_key;
 if found then
   if old.section_id<>p_section or old.fingerprint<>fingerprint then raise exception 'Request key already used.' using errcode='22023'; end if;
   return old.result;
 end if;
 if p_key is null or p_decision not in ('approved','rejected') or cardinality(p_ids) not between 1 and 500 or
   cardinality(p_ids)<>(select count(distinct id) from unnest(p_ids) id) or char_length(p_reason)>500 then
   raise exception 'Select 1 to 500 distinct requests.' using errcode='22023'; end if;
 if p_decision='approved' and coalesce((select revision from public.section_masterlists where section_id=p_section),0)<>p_revision then
   raise exception 'The masterlist changed. Review eligibility again.' using errcode='40001'; end if;
 if (select count(*) from public.pending_student_requests where id=any(p_ids) and section_id=p_section and status='pending')<>cardinality(p_ids) then
   raise exception 'Requests changed. Refresh and review again.' using errcode='40001'; end if;
 -- Lock provider associations as well as profiles for the transaction. All class
 -- decisions serialize on the section row; no partial membership/profile writes.
 perform 1 from auth.users where id in(select student_id from public.pending_student_requests where id=any(p_ids)) order by id for update;
 perform 1 from public.profiles where id in(select student_id from public.pending_student_requests where id=any(p_ids)) order by id for update;
 perform 1 from auth.identities where user_id in(select student_id from public.pending_student_requests where id=any(p_ids)) order by user_id for share;
 for request in select * from public.pending_student_requests where id=any(p_ids) and section_id=p_section order by id for update loop
   reason:=public.enrollment_match(p_section,request.student_id);
   if p_decision='approved' then
     if reason in ('identity_unverified','account_conflict','already_enrolled') or
       (reason<>'eligible' and (cardinality(p_ids)<>1 or char_length(btrim(p_reason))<8)) then
       raise exception 'This selection is not eligible. Individually verify discrepancies first.' using errcode='22023'; end if;
     insert into public.section_students(section_id,student_id) values(p_section,request.student_id);
     update public.profiles set active=true where id=request.student_id and role='student';
   end if;
   update public.pending_student_requests set status=p_decision,reviewed_by=p_actor,reviewed_at=now(),updated_at=now() where id=request.id;
   insert into public.enrollment_audit(section_id,section_name,actor,student_id,action,detail)
     values(p_section,section.name,p_actor,request.student_id,p_decision,jsonb_build_object('request',request.id,'eligibility',reason,'reason',p_reason,'masterlist_revision',p_revision));
   n:=n+1;
 end loop;
 result:=jsonb_build_object('ok',true,'status',p_decision,'count',n);
 insert into public.enrollment_operations(actor,request_key,section_id,fingerprint,result) values(p_actor,p_key,p_section,fingerprint,result);
 return result;
end $$;

create or replace function public.enrollment_join(p_student uuid,p_code_hash text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare classroom public.sections%rowtype; profile public.profiles%rowtype; address text; request_id bigint;
begin
 select s.* into classroom from public.sections s join public.section_join_codes c on c.section_id=s.id
 where c.code_hash=p_code_hash and c.revoked_at is null and s.active for update of s;
 if not found then raise exception 'Invitation code is invalid or revoked.' using errcode='22023'; end if;
 select * into profile from public.profiles where id=p_student and role='student' and active for update;
 address:=public.enrollment_verified_email(p_student);
 if profile.id is null or address is null then raise exception 'Verified Microsoft student identity required.' using errcode='42501'; end if;
 if exists(select 1 from public.section_students where section_id=classroom.id and student_id=p_student) then
 raise exception 'You are already enrolled in this class.' using errcode='23505'; end if;
 insert into public.pending_student_requests(section_id,student_id,name,email,student_number)
 values(classroom.id,p_student,profile.name,address,profile.student_number)
 on conflict(section_id,student_id) do update set status='pending',reviewed_at=null,reviewed_by=null,updated_at=now()
 where public.pending_student_requests.status<>'pending' returning id into request_id;
 return jsonb_build_object('status','pending','section',jsonb_build_object('id',classroom.id,'name',classroom.name));
end $$;

create or replace function public.enrollment_preview_counts(p_actor uuid,p_section bigint,p_emails text[])
returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
 if cardinality(p_emails)>5000 or not exists(select 1 from public.sections s join public.profiles p on p.id=s.teacher_id where s.id=p_section and s.teacher_id=p_actor and s.active and p.active and p.role='teacher') then
 raise exception 'Only the class owner can preview imports.' using errcode='42501'; end if;
 return jsonb_build_object('revision',coalesce((select revision from public.section_masterlists where section_id=p_section),0),
 'existing',(select count(*) from public.section_masterlist_entries where section_id=p_section and email=any(p_emails)));
end $$;
create or replace function public.enrollment_remove(p_actor uuid,p_section bigint,p_student uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare section public.sections%rowtype;
begin
 select * into section from public.sections where id=p_section and teacher_id=p_actor and active for update;
 if not found or not exists(select 1 from public.profiles where id=p_actor and role='teacher' and active) then
 raise exception 'Only the class owner can remove enrollment.' using errcode='42501'; end if;
 delete from public.section_students where section_id=p_section and student_id=p_student;
 if found then
   update public.pending_student_requests set status='rejected',reviewed_by=p_actor,reviewed_at=now(),updated_at=now() where section_id=p_section and student_id=p_student;
   insert into public.enrollment_audit(section_id,section_name,actor,student_id,action) values(p_section,section.name,p_actor,p_student,'enrollment_removed');
 end if;
 return jsonb_build_object('ok',true);
end $$;
revoke all on function public.enrollment_preview_counts(uuid,bigint,text[]),public.enrollment_remove(uuid,bigint,uuid) from public,anon,authenticated;
grant execute on function public.enrollment_preview_counts(uuid,bigint,text[]),public.enrollment_remove(uuid,bigint,uuid) to service_role;
revoke all on function public.enrollment_verified_email(uuid),public.enrollment_match(bigint,uuid),public.enrollment_workspace(uuid,bigint,text,integer,integer,text),
 public.enrollment_import(uuid,bigint,jsonb,bigint,uuid,text),public.enrollment_decide(uuid,bigint,bigint[],text,bigint,uuid,text),public.enrollment_join(uuid,text) from public,anon,authenticated;
grant execute on function public.enrollment_workspace(uuid,bigint,text,integer,integer,text),public.enrollment_import(uuid,bigint,jsonb,bigint,uuid,text),
 public.enrollment_decide(uuid,bigint,bigint[],text,bigint,uuid,text),public.enrollment_join(uuid,text) to service_role;
notify pgrst,'reload schema';
commit;
