import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { PGlite } from '@electric-sql/pglite';
import {
  staffAdministrationAvailable, staffAdministrationRequest,
} from '../src/server/staff-administration.mjs';
import { requirePortalRoute } from '../src/server/portal.mjs';

const adminId = '00000000-0000-4000-8000-000000000001';
const facultyId = '00000000-0000-4000-8000-000000000002';
const studentId = '00000000-0000-4000-8000-000000000003';
const migration = name => readFileSync(new URL(`../supabase/${name}.sql`, import.meta.url),'utf8');

test('Administration is additive, limits returned data and rechecks the current grant in PostgreSQL', async t => {
  const db=new PGlite();
  t.after(()=>db.close());
  await db.exec(`
    create role anon; create role authenticated; create role service_role bypassrls;
    create role supabase_auth_admin;
    create schema auth; create schema storage;
    create table auth.users(id uuid primary key, email text, email_confirmed_at timestamptz);
    create table auth.sessions(id uuid primary key, user_id uuid references auth.users(id));
    create table auth.identities(user_id uuid references auth.users(id), provider text, identity_data jsonb);
    create function auth.uid() returns uuid language sql stable as $$select null::uuid$$;
    create function auth.jwt() returns jsonb language sql stable as $$select '{}'::jsonb$$;
    create table storage.buckets(id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
    create table storage.objects(bucket_id text, name text, created_at timestamptz default now(), metadata jsonb);
    alter table storage.objects enable row level security;
  `);
  for (const name of ['schema','collaborative-review-migration','faculty-workspace-migration',
    'task-publishing-migration','student-review-workspace-migration','campus-faculty-review-migration',
    'scholar-leaderboard-migration','faculty-scholar-rankings-migration','scholar-rewards-migration',
    'storage-migration','student-microsoft-auth-migration','intelligent-enrollment-migration',
    'evidence-storage-safety-migration','academic-lifecycle-migration','staff-administration-migration',
    'staff-administration-migration']) await db.exec(migration(name));

  const sql = async (source, parameters=[]) => (await db.query(source,parameters)).rows[0]?.result;
  const read = (view, page=1, actor=adminId) => sql('select staff_administration_read($1,$2,$3) result',[actor,view,page]);
  const allowed = actor => sql('select staff_administration_allowed($1) result',[actor]);
  await db.query('insert into auth.users(id) values ($1),($2),($3)',[adminId,facultyId,studentId]);
  await db.query(`insert into profiles(id,name,role,student_number) values
    ($1,'Admin faculty','teacher',null),($2,'Regular faculty','teacher',null),($3,'Learner','student','PRIVATE-ID')`,
    [adminId,facultyId,studentId]);
  await db.query("insert into sections(teacher_id,name) values($1,'Faculty section')",[facultyId]);
  await db.query('insert into section_students(section_id,student_id) values(1,$1)',[studentId]);
  const existingReviewScope = await sql("select faculty_review_catalog($1) result",[adminId]);
  await db.exec("insert into storage.objects(bucket_id,name,metadata) values('submission-evidence','PRIVATE-PATH','{\"size\":163840}'),('submission-evidence','unknown','{}')");
  assert.equal(await allowed(adminId),false,'migration must not backfill grants');
  await assert.rejects(read('overview'),{code:'42501'});
  for(const actor of [adminId,studentId]){
    await db.query("insert into staff_administration_grants(profile_id,capability) values($1,'workspace.read')",[actor]);
  }
  assert.equal(await allowed(adminId),true);
  assert.equal(await allowed(facultyId),false);
  await assert.rejects(read('students',1,facultyId),{code:'42501'});
  await assert.rejects(read('students',1,studentId),{code:'42501'});
  assert.deepEqual(await read('overview'),{
    students:1,faculty:2,activeSections:1,archivedSections:0,pendingRequests:0,verifiedQuests:0,issuedCertificates:0,
  });
  assert.deepEqual((await read('faculty')).rows,[{name:'Admin faculty',status:'Active'},{name:'Regular faculty',status:'Active'}]);
  assert.deepEqual((await read('students')).rows,[{name:'Learner',status:'Active'}]);
  assert.deepEqual((await read('classes')).rows,[{name:'Faculty section',faculty:'Regular faculty',term:null,status:'active'}]);
  assert.deepEqual(await read('terms'),{rows:[],page:1,hasMore:false});
  const storage = await read('storage');
  assert.deepEqual(storage.storage,{bytes:163840,objects:2,unknownSizes:1});
  assert.equal(storage.policy.enabled,false);
  assert.doesNotMatch(JSON.stringify(storage),/PRIVATE-PATH/);
  await db.exec(`insert into lifecycle_audit(action, detail) select 'fixture_event','{"secret":"PRIVATE-DETAIL"}' from generate_series(1,26)`);
  assert.equal((await read('audit')).rows.length,25);
  assert.equal((await read('audit')).hasMore,true);
  assert.equal((await read('audit',2)).rows.length,1);
  assert.doesNotMatch(JSON.stringify(await read('audit')),/PRIVATE-DETAIL/);
  assert.equal(await sql("select count(*)::int result from section_reviewers"),0);
  assert.equal(await sql("select count(*)::int result from scholar_catalog_managers"),0);
  assert.equal(await sql("select count(*)::int result from lifecycle_admins"),0);
  assert.deepEqual(await sql("select faculty_review_catalog($1) result",[adminId]),existingReviewScope);

  for(const role of ['anon','authenticated','service_role']){
    assert.equal(await sql("select has_table_privilege($1,'staff_administration_grants','SELECT,INSERT,UPDATE,DELETE') result",[role]),false);
    assert.equal(await sql("select has_function_privilege($1,'staff_administration_read(uuid,text,integer)','EXECUTE') result",[role]),role==='service_role');
  }
  await db.exec('set role authenticated');
  await assert.rejects(read('overview'),{code:'42501'});
  await db.exec('reset role');
  await db.query('update profiles set active=false where id=$1',[adminId]);
  await assert.rejects(read('overview'),{code:'42501'});
  await db.query('update profiles set active=true where id=$1',[adminId]);
  await db.query('delete from staff_administration_grants where profile_id=$1',[adminId]);
  await assert.rejects(read('overview'),{code:'42501'});
});

test('Admin routes are faculty-deployment-only, read-only and use the session actor without caching', async () => {
  const env={RIZLIFE_STAFF_ADMIN_ENABLED:'true'};
  const reads=[];
  const admin={rpc:async (name,args)=>{
    reads.push({name,args});
    if (name==='staff_administration_allowed') return {data:args.p_actor===adminId};
    return args.p_actor===adminId ? {data:{students:230}} : {error:{code:'42501'}};
  }};
  const actor={id:adminId,role:'teacher'};
  assert.equal(await staffAdministrationAvailable({admin,portal:'faculty',user:actor,env:{}}),false);
  assert.equal(await staffAdministrationAvailable({admin,portal:'faculty',user:actor,env}),true);
  assert.equal(await staffAdministrationAvailable({admin,portal:'faculty',user:actor,env,
    admin:{rpc:async()=>({error:{code:'PGRST202'}})}}),false);
  assert.throws(()=>requirePortalRoute('student','/api/admin/overview'),{status:404});
  const response={writeHead(status,headers){this.status=status;this.headers=headers;},end(body){this.body=JSON.parse(body);}};
  const options={env,admin,portal:'faculty',requireUser:async(_,role)=>{assert.equal(role,'teacher');return actor;},
    req:{method:'GET'},res:response,url:new URL('https://example.test/api/admin/overview?actor=untrusted')};
  await staffAdministrationRequest(options);
  assert.deepEqual(reads.at(-1).args,{p_actor:adminId,p_view:'overview',p_page:1});
  assert.equal(response.status,200);
  assert.equal(response.headers['cache-control'],'private, no-store');
  await assert.rejects(staffAdministrationRequest({...options,req:{method:'POST'}}),{status:405});
  await assert.rejects(staffAdministrationRequest({...options,portal:'student'}),{status:404});
  await assert.rejects(staffAdministrationRequest({...options,portal:'combined'}),{status:404});
  await assert.rejects(staffAdministrationRequest({...options,requireUser:async()=>({id:facultyId})}),{status:403});
});
