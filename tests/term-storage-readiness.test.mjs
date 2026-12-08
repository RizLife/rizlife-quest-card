import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Readable } from 'node:stream';
import { test } from 'node:test';
import { PGlite } from '@electric-sql/pglite';
import { scenarios } from '../scripts/estimate-evidence-capacity.mjs';
import { academicLifecycleRequest, runEvidenceCleanup } from '../src/server/academic-lifecycle.mjs';

const migrations = [
  'schema', 'collaborative-review-migration', 'faculty-workspace-migration',
  'task-publishing-migration', 'student-review-workspace-migration',
  'campus-faculty-review-migration', 'scholar-leaderboard-migration',
  'faculty-scholar-rankings-migration', 'scholar-rewards-migration',
  'storage-migration', 'evidence-storage-safety-migration',
];

async function lifecycleFixture(t) {
  const db = new PGlite();
  t.after(() => db.close());
  await db.exec(`
    create role anon; create role authenticated; create role service_role bypassrls;
    create role supabase_auth_admin;
    create schema auth; create schema storage;
    create table auth.users(id uuid primary key, email text, email_confirmed_at timestamptz, raw_app_meta_data jsonb);
    create table auth.sessions(id uuid primary key, user_id uuid references auth.users(id) on delete cascade);
    create table auth.identities(user_id uuid references auth.users(id), provider text, identity_data jsonb);
    create function auth.uid() returns uuid language sql stable as $$ select null::uuid $$;
    create function auth.jwt() returns jsonb language sql stable as $$ select '{}'::jsonb $$;
    create table storage.buckets(id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
    create table storage.objects(bucket_id text, name text, created_at timestamptz not null default now(),
      metadata jsonb default '{"size":150000}', primary key(bucket_id,name));
    alter table storage.objects enable row level security;
  `);
  for (const name of migrations) {
    if (name === 'evidence-storage-safety-migration') break;
    await db.exec(readFileSync(new URL(`../supabase/${name}.sql`, import.meta.url), 'utf8'));
  }
  const owner = 'aaaaaaaa-0000-0000-0000-000000000001';
  const student = 'bbbbbbbb-0000-0000-0000-000000000001';
  const legacy = `${student}/1/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa.png`;
  const hashed = `${student}/1/sha256-${'a'.repeat(64)}.webp`;
  const token = 'b'.repeat(64);
  await db.query('insert into auth.users(id) values ($1), ($2)', [owner, student]);
  await db.query("insert into profiles(id,name,role) values ($1,'Faculty owner','teacher'),($2,'Fixture student','student')", [owner, student]);
  await db.query("insert into sections(teacher_id,name,academic_term) values ($1,'Old section','Term 1'),($1,'Next section','Term 2')", [owner]);
  await db.query('insert into section_students(section_id,student_id) values (1,$1),(2,$1)', [student]);
  await db.exec(`insert into quests(section_id,quest_slot,title,description,requirement) values
    (1,1,'Fixture activity','Instructions','Evidence'),(2,1,'Fixture activity','Instructions','Evidence')`);
  await db.query("insert into storage.objects(bucket_id,name) values ('submission-evidence',$1),('submission-evidence',$2)", [legacy, hashed]);
  // Pre-migration historical rows can contain cross-quest references.
  await db.query(`insert into submissions(student_id,quest_id,evidence_type,evidence,status) values
    ($1,1,'image',$2,'rejected'),($1,1,'image',$3,'verified'),($1,2,'image',$2,'submitted')`, [student, legacy, hashed]);
  await db.exec(readFileSync(new URL('../supabase/evidence-storage-safety-migration.sql', import.meta.url), 'utf8'));
  await db.query(`insert into scholar_certificates(student_id,issuer_id,section_id,recipient,issuer,section_name,term,
    template_version,award_title,course_title,achievement,verification_origin,finalized_signature,evidence_snapshot)
    values($1,$2,1,'Fixture student','Faculty owner','Old section','Term 1',1,'Award','Course','Completed',
    'https://example.test','fixture-signature','[]'::jsonb)`, [student, owner]);
  await db.query('insert into scholar_certificate_publication(certificate_id,token,display_name,approved_by) select id,$1,recipient,$2 from scholar_certificates', [token, owner]);
  const verify = async () => (await db.query('select scholar_public_verify($1,0) as certificate', [token])).rows[0].certificate;
  return { db, owner, student, legacy, hashed, verify };
}

test('single current class preserves existing rows and guards requests, approvals and reopening', async t => {
  const {db, owner, student, verify}=await lifecycleFixture(t);
  for(const name of ['student-microsoft-auth-migration','intelligent-enrollment-migration','academic-lifecycle-migration']) {
    await db.exec(readFileSync(new URL(`../supabase/${name}.sql`,import.meta.url),'utf8'));
  }
  await db.query(`insert into section_join_codes(section_id,code,code_hash,created_by,expires_at)
    values(2,'RZ-ABC123-DEF456',$1,$2,now()+interval '10 years')`,['c'.repeat(64),owner]);
  const snapshot=async()=> (await db.query(`select
    (select jsonb_agg(to_jsonb(p) order by p.id) from profiles p) as profiles,
    (select jsonb_agg(to_jsonb(c) order by c.id) from section_join_codes c) as invitations,
    (select jsonb_agg(to_jsonb(m) order by m.section_id,m.student_id) from section_students m) as enrollments,
    (select jsonb_agg(to_jsonb(a) order by a.id) from submissions a) as submissions,
    (select jsonb_agg(to_jsonb(c) order by c.id) from scholar_certificates c) as certificates`)).rows[0];
  const previous=await snapshot();
  const certificate=await verify();
  const migration=readFileSync(new URL('../supabase/single-current-class-migration.sql',import.meta.url),'utf8');
  const check=readFileSync(new URL('../docs/single-current-class-schema-check.sql',import.meta.url),'utf8');
  assert.deepEqual((await db.query(check)).rows[0],{enabled_enrollment_guards:0,students_with_multiple_current_classes:1});
  await db.exec(migration);
  await db.exec(migration);
  assert.deepEqual((await db.query(check)).rows[0],{enabled_enrollment_guards:4,students_with_multiple_current_classes:1});
  assert.deepEqual(await snapshot(),previous);
  assert.deepEqual(await verify(),certificate);
  const memberships=async()=> (await db.query('select section_id from section_students where student_id=$1 order by section_id',[student])).rows.map(row=>Number(row.section_id));
  assert.deepEqual(await memberships(),[1,2]);
  await db.exec("insert into academic_terms(label,ends_at) values('Term 1',now()-interval '8 days');");
  await db.query('insert into lifecycle_admins values($1)',[owner]);
  await db.query("select lifecycle_manage($1,'assign_term','{\"section\":1,\"termId\":1}')",[owner]);
  await db.query("insert into sections(id,teacher_id,name) values(3,$1,'Current section')",[owner]);
  const request=()=>db.query("insert into pending_student_requests(section_id,student_id,name,email,student_number) values (3,$1,'Fixture student','fixture@student.apc.edu.ph','S-123')",[student]);
  const enroll=()=>db.query('insert into section_students(section_id,student_id) values(3,$1)',[student]);
  await assert.rejects(request(),{code:'23505'});
  await assert.rejects(enroll(),{code:'23505'});
  await assert.rejects(db.exec("update academic_terms set ends_at=now()+interval '1 day' where id=1"),{code:'23505'});
  await db.exec('update sections set active=false where id=2');
  await request();
  await enroll();
  assert.deepEqual(await memberships(),[1,2,3]);
  await assert.rejects(db.exec('update sections set active=true where id=2'),{code:'23505'});
  await assert.rejects(db.exec('update sections set term_id=null where id=1'),{code:'23505'});

  // Two direct writes in one statement must fail atomically, even on an empty roster.
  const second='bbbbbbbb-0000-0000-0000-000000000002';
  await db.query('insert into auth.users(id) values($1)',[second]);
  await db.query("insert into profiles(id,name,role) values($1,'Second fixture','student')",[second]);
  await db.query("insert into sections(id,teacher_id,name) values(4,$1,'Another current section')",[owner]);
  await assert.rejects(db.query('insert into section_students(section_id,student_id) values(3,$1),(4,$1)',[second]),{code:'23505'});
  assert.equal((await db.query('select count(*)::int n from section_students where student_id=$1',[second])).rows[0].n,0);
  assert.deepEqual((await db.query(check)).rows[0],{enabled_enrollment_guards:4,students_with_multiple_current_classes:0});
});

test('pre-lifecycle class deletion leaves hash objects and returns legacy paths still referenced elsewhere', async t => {
  const { db, owner, student, legacy, hashed, verify } = await lifecycleFixture(t);
  const before = await verify();
  assert.equal(before.revoked, false);
  assert.deepEqual((await db.query("select public, file_size_limit from storage.buckets where id='submission-evidence'")).rows[0], {public:false, file_size_limit:5242880});
  for (const role of ['anon', 'authenticated']) {
    const {rows:[grants]} = await db.query(`select has_function_privilege($1,'delete_owned_class(uuid,bigint)','EXECUTE') as deletion,
      has_function_privilege($1,'scholar_public_verify(text,integer)','EXECUTE') as verify`, [role]);
    assert.deepEqual(grants, {deletion:false, verify:false});
  }
  await assert.rejects(db.query('select delete_owned_class($1,1)', [student]), {code:'42501'});
  const {rows:[result]} = await db.query('select delete_owned_class($1,1) as paths', [owner]);
  assert.deepEqual(result.paths, [legacy], 'the existing API would send only this still-referenced path to Storage');
  assert.equal((await db.query('select count(*)::int as n from submissions where quest_id=1')).rows[0].n, 0);
  assert.equal((await db.query('select count(*)::int as n from submissions where evidence=$1', [legacy])).rows[0].n, 1);
  assert.equal((await db.query('select count(*)::int as n from storage.objects where name=$1', [hashed])).rows[0].n, 1);
  assert.deepEqual(await verify(), before);
  await db.query('delete from auth.users where id=$1', [student]); // Disposable fixture only.
  assert.equal((await db.query('select count(*)::int as n from submissions')).rows[0].n, 0);
  assert.equal((await db.query('select count(*)::int as n from storage.objects')).rows[0].n, 2);
  assert.deepEqual(await verify(), before);
  t.diagnostic('Confirmed gaps in existing deletion. The hash-addressed file remains and the legacy path still has an active reference. Certificate verification data survives.');
});

test('lifecycle migration protects historical and shared evidence and safely retries partial removals', async t => {
  const { db, owner, student, legacy, hashed, verify } = await lifecycleFixture(t);
  const migration = readFileSync(new URL('../supabase/academic-lifecycle-migration.sql', import.meta.url), 'utf8');
  // A legacy status can remain pending after the attempt has been superseded.
  await db.query("update submissions set status='submitted' where quest_id=1 and evidence=$1",[legacy]);
  for (const name of ['student-microsoft-auth-migration','intelligent-enrollment-migration']) {
    await db.exec(readFileSync(new URL(`../supabase/${name}.sql`, import.meta.url), 'utf8'));
  }
  await db.exec(migration);
  await db.exec(migration);
  const value = async (sql, args=[]) => (await db.query(sql,args)).rows[0]?.result;
  const manage = (action,data={},actor=owner) => value('select lifecycle_manage($1,$2,$3) result',[actor,action,data]);
  const inventory = (actor=owner) => value('select evidence_cleanup_inventory($1) result',[actor]);
  const claim = async () => (await db.query('select * from evidence_cleanup_claim(10)')).rows;
  const authorize = jobs => value('select evidence_cleanup_authorize($1) result',[JSON.stringify(jobs)]);
  const {rows:[rights]} = await db.query(`select
    has_function_privilege('authenticated','evidence_cleanup_claim(int)','EXECUTE') as worker,
    has_function_privilege('anon','lifecycle_manage(uuid,text,jsonb)','EXECUTE') as manager`);
  assert.deepEqual(rights,{worker:false,manager:false});
  await db.exec(`grant usage on schema storage to authenticated;
    grant select,delete on storage.objects to authenticated;
    create policy fixture_permissive on storage.objects for all to authenticated using (true) with check (true);
    set role authenticated`);
  assert.equal(await value("select count(*)::int result from storage.objects where bucket_id='submission-evidence'"),0);
  assert.equal((await db.query("delete from storage.objects where bucket_id='submission-evidence'")).affectedRows,0);
  await db.exec('reset role');
  await assert.rejects(inventory(), {code:'42501'});
  await db.query('insert into lifecycle_admins values ($1)', [owner]);
  await assert.rejects(manage('policy', {enabled:true}, student), {code:'42501'});
  await assert.rejects(manage('policy', {enabled:true}), {code:'23514'});
  await assert.rejects(db.query('select delete_owned_class($1,1)',[owner]), {code:'55000'});
  await assert.rejects(db.query('delete from auth.users where id=$1',[student]), {code:'55000'});
  await assert.rejects(manage('retire_student',{student}), {code:'55000'});
  const empty=(await db.query("insert into sections(teacher_id,name) values($1,'Empty fixture') returning id",[owner])).rows[0].id;
  assert.deepEqual(await value('select lifecycle_delete_empty_class($1,$2) result',[owner,empty]),[]);
  const emptyStudent='bbbbbbbb-0000-0000-0000-000000000002';
  await db.query('insert into auth.users(id) values($1)',[emptyStudent]);
  await db.query("insert into profiles(id,name,role) values($1,'Empty fixture','student')",[emptyStudent]);
  assert.deepEqual(await manage('retire_student',{student:emptyStudent}),{retired:true,canDeleteAuth:true});
  await db.query('delete from auth.users where id=$1',[emptyStudent]);
  assert.deepEqual(await manage('retire_student',{student:emptyStudent}),{retired:true,canDeleteAuth:true,alreadyDeleted:true});

  const grace = await manage('term', {label:'Grace fixture',endsAt:new Date(Date.now()-86400000).toISOString()});
  const completed = await manage('term', {label:'Term 1',endsAt:new Date(Date.now()-10*86400000).toISOString()});
  await manage('assign_term',{section:2,termId:grace.termId});
  assert.equal((await manage('section',{section:2})).state,'grace');
  await assert.rejects(manage('archive',{section:2}),{code:'55000'});
  await manage('assign_term',{section:1,termId:completed.termId});
  assert.equal((await manage('section',{section:1})).state,'completed');
  await assert.rejects(db.query("insert into quests(section_id,quest_slot,title,description,requirement) values(1,2,'Closed quest','Instructions','Evidence')"),{code:'42501'});
  assert.deepEqual(await manage('archive',{section:1}),{archived:true});
  assert.deepEqual(await claim(),[]);
  const hold = await manage('hold',{section:1,student,reason:'Open appeal'});
  await manage('policy',{startEvent:'term_end',evidenceDays:3,orphanDays:2,approvalReference:'Synthetic test approval',enabled:true});
  assert.ok((await inventory()).files.every(file=>file.eligibility==='protected_reference'));
  assert.deepEqual(await claim(),[]);
  await manage('release',{holdId:hold.holdId});

  const orphan=`${student}/2/sha256-${'c'.repeat(64)}.webp`;
  await db.query("insert into storage.objects(bucket_id,name,created_at) values('submission-evidence',$1,now()-interval '4 days')",[orphan]);
  await db.exec("insert into storage.objects(bucket_id,name,created_at) values('submission-evidence','unclassified/import.png',now()-interval '4 days')");
  const orphanHold=await manage('hold',{section:2,reason:'Hold includes unattached evidence'});
  assert.equal((await inventory()).files.find(file=>file.path===orphan).eligibility,'protected_hold');
  assert.equal((await inventory()).files.find(file=>file.path==='unclassified/import.png').eligibility,'unrecognized_path');
  await manage('release',{holdId:orphanHold.holdId});
  assert.equal(await value('select evidence_reserve_upload($1) result',[orphan]),true);
  assert.equal((await inventory()).files.find(file=>file.path===orphan).eligibility,'upload_in_progress');
  const before=await verify();
  const first=await claim();
  assert.deepEqual(first.map(job=>job.path),[hashed]);
  const lateHold=await manage('hold',{section:1,student,reason:'Appeal filed before removal'});
  assert.equal(lateHold.unresolvedDispatches,0);
  assert.deepEqual(await authorize(first),[]);
  await manage('release',{holdId:lateHold.holdId});
  assert.deepEqual(await authorize(first),first);
  assert.deepEqual(await authorize(first),[]);
  const dispatchedHold=await manage('hold',{section:1,student,reason:'Appeal filed after authorization'});
  assert.equal(dispatchedHold.unresolvedDispatches,1);
  assert.equal(await value("select (detail->>'unresolvedDispatches')::int result from lifecycle_audit where action='hold' order by id desc limit 1"),1);
  assert.equal(await value('select evidence_reserve_upload($1) result',[hashed]),false);
  assert.deepEqual(await claim(),[]);
  assert.equal(await value('select evidence_cleanup_finish_batch($1,$2) result',[JSON.stringify(first),'temporary storage error']),0);
  await manage('release',{holdId:dispatchedHold.holdId});
  await db.exec("update evidence_cleanup_queue set next_at=now(),upload_until=now()-interval '1 second'");
  const storageCalls=[];
  const admin={
    async rpc(name,p){
      if(name==='evidence_cleanup_claim') return {data:await claim()};
      if(name==='evidence_cleanup_authorize') return {data:await value('select evidence_cleanup_authorize($1) result',[JSON.stringify(p.p_jobs)])};
      return {data:await value('select evidence_cleanup_finish_batch($1,$2) result',[JSON.stringify(p.p_jobs),p.p_error])};
    },
    storage:{from(bucket){assert.equal(bucket,'submission-evidence');return {async remove(paths){
      storageCalls.push(paths);
      await db.query("delete from storage.objects where bucket_id='submission-evidence' and name=$1",[hashed]); // Storage API test double.
      return {error:{statusCode:'503'}};
    }};}},
  };
  assert.deepEqual(await runEvidenceCleanup(admin),{claimed:2,removed:1,retry:1});
  assert.deepEqual(storageCalls,[[hashed,orphan]]);
  assert.equal(await value('select count(*)::int result from submissions where evidence_removed_at is not null'),1);
  assert.equal(await value('select count(*)::int result from submissions where evidence=$1 and evidence_removed_at is null',[legacy]),2);
  await db.query('update evidence_cleanup_queue set next_at=now() where path=$1',[orphan]);
  const retry=await claim();
  assert.deepEqual(retry.map(job=>job.path),[orphan]);
  assert.deepEqual(await authorize(retry),retry);
  await db.query('delete from storage.objects where name=$1',[orphan]);
  assert.equal(await value('select evidence_cleanup_finish_batch($1) result',[JSON.stringify(retry)]),1);
  assert.deepEqual(await claim(),[]);
  await db.query("insert into storage.objects(bucket_id,name) values('submission-evidence',$1)",[orphan]);
  assert.equal((await inventory()).files.find(file=>file.path===orphan).reappeared,true);
  assert.deepEqual(await claim(),[], 'a reappearing orphan must age under the current policy');
  await db.query("update storage.objects set created_at=now()-interval '4 days' where name=$1",[orphan]);
  const reappeared=await claim();
  assert.deepEqual(reappeared.map(job=>job.path),[orphan]);
  assert.deepEqual(await authorize(reappeared),reappeared);
  await db.query('delete from storage.objects where name=$1',[orphan]);
  assert.equal(await value('select evidence_cleanup_finish_batch($1) result',[JSON.stringify(reappeared)]),1);
  assert.deepEqual(await verify(),before);
  assert.equal(await value('select count(*)::int result from submissions'),3);

  await db.exec("update submissions set status='verified' where quest_id=2");
  assert.deepEqual(await manage('retire_student',{student}),{retired:true,canDeleteAuth:false});
  assert.equal(await value('select active result from profiles where id=$1',[student]),false);
  assert.equal(await value('select count(*)::int result from faculty_review_index where student_id=$1',[student]),2);
  assert.equal(await value('select count(*)::int result from faculty_enrollment_index where id=$1',[student]),2);
  await assert.rejects(db.query('update profiles set active=true where id=$1',[student]),{code:'42501'});
  await assert.rejects(db.query('delete from auth.users where id=$1',[student]),{code:'55000'});
  assert.deepEqual(await verify(),before);
});

test('scheduled route remains disabled by default and rejects mismatched authorization', async () => {
  const options={req:{method:'GET',headers:{}},url:new URL('https://example.test/api/internal/evidence-cleanup'),portal:'faculty',env:{}};
  await assert.rejects(academicLifecycleRequest(options),{status:404});
  await assert.rejects(academicLifecycleRequest({...options,env:{RIZLIFE_EVIDENCE_CLEANUP_ENABLED:'true',CRON_SECRET:'fixture'}}),{status:401});
});

test('lifecycle API blocks permanent deletion and policy activation while preserving retirement and drafts', async () => {
  const calls=[];
  const request=body=>academicLifecycleRequest({
    req:Object.assign(Readable.from([Buffer.from(JSON.stringify(body))]),{method:'POST'}),
    url:new URL('https://example.test/api/teacher/lifecycle'),env:{},portal:'faculty',
    res:{writeHead(status){assert.equal(status,200);},end(){}},
    requireUser:async()=>({id:'faculty'}),
    admin:{async rpc(name,args){calls.push([name,args.p_action]);return {data:{retired:true,canDeleteAuth:true}};}},
  });
  await assert.rejects(request({action:'delete_student',confirmation:'DELETE STUDENT',student:'fixture'}),{status:403});
  await assert.rejects(request({action:'policy',enabled:true}),{status:403});
  assert.deepEqual(calls,[]);
  await request({action:'retire_student',student:'fixture'});
  await request({action:'policy',enabled:false});
  assert.deepEqual(calls,[['lifecycle_manage','retire_student'],['lifecycle_manage','policy']]);
});

test('two 300-student terms model grace, policy holds, overlap and verified storage reclamation', t => {
  // This is a separate capacity model in disposable memory.
  const { imageQuests, meanKB } = scenarios.expected;
  const day = 86_400_000;
  const finals = Date.UTC(2026, 11, 1);
  const graceEnds = finals + 7 * day;
  const objects = new Map();
  const attempts = [];
  const protectedObjects = new Set();
  const addObject = (key, term) => objects.set(key, { term, bytes: meanKB * 1000 });
  const addCohort = (term, students, firstStudent = 1) => {
    for (let student = firstStudent; student <= students; student++) {
      for (let quest = 1; quest <= imageQuests; quest++) {
        const key = `${term}/${student}/${quest}/first`;
        addObject(key, term);
        attempts.push({ term, key });
        if (quest <= 3) {
          const next = (student * 3 + quest) % 5 === 0 ? key : `${term}/${student}/${quest}/replacement`;
          addObject(next, term);
          attempts.push({ term, key: next });
        }
      }
    }
  };
  const bytes = () => [...objects.values()].reduce((sum, object) => sum + object.bytes, 0);
  const dryRun = ({ now, approvedCutoff, archived, finalized }) => {
    if (!archived || !finalized || approvedCutoff == null || now < approvedCutoff || now < graceEnds) return [];
    const active = new Set(attempts.filter(attempt => attempt.term === 2).map(attempt => attempt.key));
    return [...objects].filter(([key, object]) => object.term === 1 && !protectedObjects.has(key) && !active.has(key)).map(([key]) => key);
  };

  addCohort(1, 300);
  assert.equal(attempts.length, 4500);
  assert.equal(objects.size, 4320);
  assert.equal(bytes(), 648_000_000);
  addCohort(2, 150); // Half the next cohort reaches this volume during overlap.
  assert.equal(bytes() + 35_000_000, 1_007_000_000); // 600 avatars plus shared allowance.
  assert.deepEqual(dryRun({ now: graceEnds + day, archived: true, finalized: true }), []);
  const fixtureCutoff = graceEnds + 30 * day; // Synthetic approval for the model only.
  const eligible = { now: fixtureCutoff, approvedCutoff: fixtureCutoff, archived: true, finalized: true };
  assert.deepEqual(dryRun({ ...eligible, now: graceEnds - 1, approvedCutoff: finals }), []);
  assert.deepEqual(dryRun({ ...eligible, finalized: false }), []);
  assert.deepEqual(dryRun({ ...eligible, archived: false }), []);
  assert.deepEqual(dryRun({ ...eligible, now: fixtureCutoff - 1 }), []);

  const held = '1/1/1/first';
  const shared = '1/1/2/first';
  protectedObjects.add(held);
  attempts.push({ term: 2, key: shared }); // A pre-guard historical anomaly.
  addObject('1/abandoned-failed-write', 1);
  const removable = dryRun(eligible);
  assert.equal(removable.length, 4319);
  assert.ok(removable.includes('1/abandoned-failed-write'));
  assert.ok(!removable.includes(held) && !removable.includes(shared));
  // Simulate one removal failing, and only retry after re-running eligibility.
  const failed = removable.at(-1);
  for (const key of removable) if (key !== failed) objects.delete(key);
  assert.deepEqual(dryRun(eligible), [failed]);
  for (const key of dryRun(eligible)) objects.delete(key);
  assert.deepEqual(dryRun(eligible), []);
  assert.equal([...objects.values()].filter(object => object.term === 1).length, 2);
  assert.equal(attempts.filter(attempt => attempt.term === 1).length, 4500, 'academic attempt history is retained in the model');
  assert.ok(attempts.filter(attempt => attempt.term === 2).every(attempt => objects.has(attempt.key)));
  addCohort(2, 300, 151);
  assert.equal(bytes() + 35_000_000, 683_300_000);
  t.diagnostic('Model only: 668 MB first term; 1,007 MB at half next-term overlap; 683.3 MB after eligible cleanup and full second term, including two protected files.');
});
