-- Pending approval. Additive validation for NEW submissions only.
-- Does not delete or rewrite academic evidence, policies, Storage or history.
begin;
create or replace function public.guard_submission_evidence()
returns trigger language plpgsql security definer set search_path='' as $$
declare policy jsonb; expected_prefix text;
begin
 select q.evidence_policy into policy from public.quests q where q.id=new.quest_id;
 if new.evidence_type='image' then
   expected_prefix:=new.student_id::text||'/'||new.quest_id::text||'/';
   if left(new.evidence,char_length(expected_prefix))<>expected_prefix
     or substring(new.evidence from char_length(expected_prefix)+1)!~ '^[a-zA-Z0-9_-]+[.](jpg|png|webp)$'
     or not exists(select 1 from storage.objects o where o.bucket_id='submission-evidence' and o.name=new.evidence)
   then raise exception 'An authorized uploaded image is required.' using errcode='42501'; end if;
 end if;
 if (new.evidence_type='link' and new.evidence !~* '^https?://[^[:space:]]+$')
   or (new.proof_link is not null and new.proof_link !~* '^https?://[^[:space:]]+$') then
   raise exception 'Use a valid HTTP or HTTPS evidence link.' using errcode='22023'; end if;
 if policy is not null then
   if not (policy->'types' @> jsonb_build_array(new.evidence_type))
     or (new.proof_link is not null and not(policy->'types' @> '["link"]'::jsonb))
     or (policy->>'mode'='both' and (new.evidence_type<>'image' or nullif(btrim(new.proof_link),'') is null))
   then raise exception 'Provide the configured evidence types.' using errcode='22023'; end if;
 end if;
 return new;
end $$;
revoke all on function public.guard_submission_evidence() from public,anon,authenticated;
drop trigger if exists submissions_guard_evidence on public.submissions;
create trigger submissions_guard_evidence before insert on public.submissions for each row execute function public.guard_submission_evidence();
notify pgrst,'reload schema';
commit;
