begin;

-- An empty settings table leaves the existing login policy active.
create table if not exists public.student_microsoft_settings (
  singleton boolean primary key default true check (singleton)
);
-- Preserve an existing activation row when upgrading from the tenant-specific version.
alter table public.student_microsoft_settings add column if not exists tenant_id uuid;
alter table public.student_microsoft_settings alter column tenant_id drop not null;
create table if not exists public.student_microsoft_identities (
  user_id uuid primary key references auth.users(id) on delete cascade,
  tenant_id uuid not null,
  subject_id uuid not null,
  unique (tenant_id, subject_id)
);
create table if not exists public.student_microsoft_sessions (
  id uuid primary key references auth.sessions(id) on delete cascade,
  user_id uuid not null references public.student_microsoft_identities(user_id) on delete cascade,
  tenant_id uuid not null,
  subject_id uuid not null
);
alter table public.student_microsoft_settings enable row level security;
alter table public.student_microsoft_identities enable row level security;
alter table public.student_microsoft_sessions enable row level security;
revoke all on public.student_microsoft_settings, public.student_microsoft_identities,
  public.student_microsoft_sessions from public, anon, authenticated;
grant select, delete on public.student_microsoft_sessions to service_role;

create or replace function public.rizlife_verified_microsoft_identity(identity_data jsonb, address text)
returns boolean language sql immutable set search_path = '' as $$
  select identity_data#>>'{custom_claims,tid}' ~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
    and identity_data->>'iss' = 'https://login.microsoftonline.com/' || (identity_data#>>'{custom_claims,tid}') || '/v2.0'
    and identity_data#>>'{custom_claims,oid}' ~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
    and identity_data#>>'{custom_claims,xms_edov}' in ('true', '1')
    and identity_data->'email_verified' = 'true'::jsonb
    and lower(identity_data->>'email') = lower(address)
    and lower(address) ~ '^[^@[:space:]]+@student[.]apc[.]edu[.]ph$';
$$;
revoke all on function public.rizlife_verified_microsoft_identity(jsonb, text) from public, anon, authenticated;

-- Before Supabase issues an OAuth token, reject invalid institutional accounts
-- and any OAuth attempt linked to a faculty profile. Password sign-in is unaffected.
create or replace function public.rizlife_student_access_token_hook(event jsonb)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  enabled boolean;
  actor uuid := (event->>'user_id')::uuid;
begin
  select exists (select 1 from public.student_microsoft_settings) into enabled;
  if enabled and event->>'authentication_method' = 'password'
    and exists (select 1 from public.profiles where id = actor and role = 'student') then
    return jsonb_build_object('error', jsonb_build_object('http_code', 403,
      'message', 'Students must sign in with their official APC Microsoft account.'));
  end if;
  if enabled and event->>'authentication_method' = 'oauth' then
    if exists (select 1 from public.profiles where id = actor and role = 'teacher')
      or not exists (
        select 1 from auth.identities i join auth.users u on u.id = i.user_id
        where i.user_id = actor and i.provider = 'azure'
          and public.rizlife_verified_microsoft_identity(i.identity_data, u.email)
          and u.email_confirmed_at is not null
          and not exists (select 1 from public.student_microsoft_identities linked
            where linked.user_id = actor and (linked.tenant_id::text is distinct from lower(i.identity_data#>>'{custom_claims,tid}')
              or linked.subject_id::text is distinct from lower(i.identity_data#>>'{custom_claims,oid}')))
      ) then
      return jsonb_build_object('error', jsonb_build_object('http_code', 403,
        'message', 'Use your official APC student Microsoft account.'));
    end if;
  end if;
  return jsonb_build_object('claims', event->'claims');
end;
$$;
revoke all on function public.rizlife_student_access_token_hook(jsonb) from public, anon, authenticated;
grant execute on function public.rizlife_student_access_token_hook(jsonb) to supabase_auth_admin;

create or replace function public.record_student_microsoft_session(p_user uuid, p_session uuid, p_tenant uuid, p_subject uuid)
returns text language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.student_microsoft_settings)
    or not exists (select 1 from auth.sessions where id = p_session and user_id = p_user)
    or not exists (select 1 from auth.identities i join auth.users u on u.id = i.user_id
      where i.user_id = p_user and i.provider = 'azure' and u.email_confirmed_at is not null
        and lower(i.identity_data#>>'{custom_claims,tid}') = p_tenant::text
        and lower(i.identity_data#>>'{custom_claims,oid}') = p_subject::text
        and public.rizlife_verified_microsoft_identity(i.identity_data, u.email))
    or exists (select 1 from public.profiles where id = p_user and role <> 'student') then
    return null;
  end if;
  insert into public.student_microsoft_identities(user_id, tenant_id, subject_id)
  values (p_user, p_tenant, p_subject) on conflict do nothing;
  if not exists (select 1 from public.student_microsoft_identities
    where user_id = p_user and tenant_id = p_tenant and subject_id = p_subject) then
    return null;
  end if;
  insert into public.student_microsoft_sessions(id, user_id, tenant_id, subject_id)
  values (p_session, p_user, p_tenant, p_subject) on conflict (id) do nothing;
  if exists (select 1 from public.profiles where id = p_user and active and nullif(btrim(student_number), '') is not null) then
    return 'ready';
  end if;
  return 'setup';
end;
$$;

create or replace function public.complete_student_microsoft_setup(
  p_user uuid, p_session uuid, p_tenant uuid, p_name text, p_student_number text, p_code_hash text
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  school_email text;
  profile public.profiles%rowtype;
  approval text;
  section bigint;
  needs_code boolean;
begin
  if not exists (select 1 from public.student_microsoft_sessions s
    where s.id = p_session and s.user_id = p_user and s.tenant_id = p_tenant)
    or not exists (select 1 from public.student_microsoft_settings) then
    return jsonb_build_object('status', 'denied');
  end if;
  select lower(email) into school_email from auth.users where id = p_user for update;
  if school_email is null or school_email !~ '^[^@[:space:]]+@student[.]apc[.]edu[.]ph$' then
    return jsonb_build_object('status', 'denied');
  end if;
  select * into profile from public.profiles where id = p_user for update;
  needs_code := profile.id is null;
  if not needs_code and profile.role <> 'student' then
    return jsonb_build_object('status', 'denied');
  end if;
  if not needs_code and not profile.active then
    select status into approval from public.pending_student_requests where student_id = p_user;
    return jsonb_build_object('status', case when approval in ('pending', 'rejected') then approval else 'denied' end);
  end if;
  if not needs_code and nullif(btrim(profile.student_number), '') is not null then
    return jsonb_build_object('status', 'ready');
  end if;
  if p_name is null then return jsonb_build_object('status', 'setup', 'needsCode', needs_code); end if;
  if not needs_code then
    update public.profiles set name = p_name, student_number = p_student_number where id = p_user;
    return jsonb_build_object('status', 'ready');
  end if;
  select s.id into section from public.section_join_codes jc
    join public.sections s on s.id = jc.section_id and s.active
    where jc.code_hash = p_code_hash and jc.revoked_at is null for share of jc, s;
  if section is null then return jsonb_build_object('status', 'invalid_code'); end if;
  insert into public.profiles(id, name, student_number, role, active)
    values (p_user, p_name, p_student_number, 'student', false);
  insert into public.pending_student_requests(section_id, student_id, name, email, student_number)
    values (section, p_user, p_name, school_email, p_student_number);
  return jsonb_build_object('status', 'pending');
end;
$$;

revoke all on function public.record_student_microsoft_session(uuid, uuid, uuid, uuid),
  public.complete_student_microsoft_setup(uuid, uuid, uuid, text, text, text) from public, anon, authenticated;
grant execute on function public.record_student_microsoft_session(uuid, uuid, uuid, uuid),
  public.complete_student_microsoft_setup(uuid, uuid, uuid, text, text, text) to service_role;

create or replace function public.rizlife_session_has_workspace_access()
returns boolean language sql stable security definer set search_path = '' as $$
  select not exists (select 1 from public.student_microsoft_settings) or exists (
    select 1 from public.profiles p where p.id = auth.uid() and p.active and (
      (p.role = 'teacher' and coalesce(auth.jwt()->'amr', '[]'::jsonb) @> '[{"method":"password"}]')
      or (p.role = 'student' and nullif(btrim(p.student_number), '') is not null and exists (
        select 1 from public.student_microsoft_sessions s
        where s.user_id = p.id and s.id::text = auth.jwt()->>'session_id'
      ))
    )
  );
$$;
revoke all on function public.rizlife_session_has_workspace_access() from public, anon;
grant execute on function public.rizlife_session_has_workspace_access() to authenticated;

do $$
declare
  relation text;
begin
  foreach relation in array array['profiles', 'sections', 'section_students', 'quests', 'submissions',
    'section_join_codes', 'pending_student_requests', 'review_events', 'faculty_notifications', 'section_reviewers', 'task_publications'] loop
    if to_regclass('public.' || relation) is not null then
      execute format('drop policy if exists rizlife_workspace_session on public.%I', relation);
      execute format('create policy rizlife_workspace_session on public.%I as restrictive for all to authenticated using ((select public.rizlife_session_has_workspace_access()))', relation);
    end if;
  end loop;
  drop policy if exists rizlife_workspace_session on storage.objects;
  create policy rizlife_workspace_session on storage.objects as restrictive for all to authenticated
    using (bucket_id not in ('submission-evidence', 'profile-avatars') or (select public.rizlife_session_has_workspace_access()));
end;
$$;

commit;
