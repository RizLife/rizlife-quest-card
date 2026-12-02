import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {PGlite} from '@electric-sql/pglite';

test('PostgreSQL migration, academic scale, role policies and transactional reviews',async t=>{
  const db=new PGlite();
  try {
    await db.exec(`
      create role anon; create role authenticated; create role service_role bypassrls;
      create schema auth; create table auth.users(id uuid primary key);
      create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
      grant usage on schema auth to authenticated;
      grant execute on function auth.uid() to authenticated;
    `);
    await db.exec(readFileSync(new URL('../supabase/schema.sql',import.meta.url),'utf8'));
    const migration=readFileSync(new URL('../supabase/collaborative-review-migration.sql',import.meta.url),'utf8');
    await db.exec(migration);
    await db.exec(migration); // Safe rerun after a deploy interruption.
    await db.exec("alter table auth.users add column email text, add column email_confirmed_at timestamptz, add column raw_app_meta_data jsonb default '{}'::jsonb;");
    const workspaceMigration=readFileSync(new URL('../supabase/faculty-workspace-migration.sql',import.meta.url),'utf8');
    await db.exec(workspaceMigration);
    await db.exec(workspaceMigration);
    const taskMigration=readFileSync(new URL('../supabase/task-publishing-migration.sql',import.meta.url),'utf8');
    await db.exec(taskMigration);await db.exec(taskMigration);
    const studentReviewMigration=readFileSync(new URL('../supabase/student-review-workspace-migration.sql',import.meta.url),'utf8');
    await db.exec(studentReviewMigration);
    await db.exec(studentReviewMigration);
    await db.exec(`
      insert into auth.users select md5('teacher-'||i)::uuid from generate_series(1,10) i;
      insert into auth.users select md5('student-'||i)::uuid from generate_series(1,600) i;
      insert into profiles(id,name,role) select md5('teacher-'||i)::uuid,'Faculty '||i,'teacher' from generate_series(1,10) i;
      insert into profiles(id,name,role,student_number) select md5('student-'||i)::uuid,'Student '||i,'student','S-'||i from generate_series(1,600) i;
      insert into sections(teacher_id,name) select md5('teacher-'||((i-1)/2+1))::uuid,'Section '||i from generate_series(1,20) i;
      insert into section_students(section_id,student_id) select (i-1)/30+1,md5('student-'||i)::uuid from generate_series(1,600) i;
      insert into quests(quest_slot,title,description,requirement,section_id,created_by)
        select n,'Quest '||n,'Read and reflect on the assigned chapter','Written reflection',s.id,s.teacher_id from sections s cross join generate_series(1,24) n order by s.id,n;
      insert into submissions(student_id,quest_id,evidence_type,evidence)
        select e.student_id,q.id,'text','A course reflection with supporting evidence.' from section_students e join quests q on q.section_id=e.section_id;
      update submissions set status=case when id%3=0 then 'verified' when id%3=1 then 'rejected' else 'submitted' end;
      insert into section_reviewers(section_id,teacher_id,granted_by) values(1,md5('teacher-2')::uuid,md5('teacher-1')::uuid);
    `);
    await db.exec('analyze');
    const scalar=async sql=>(await db.query(sql)).rows[0];
    const asUser=async(type,user,callback)=>{
      await db.exec(`set role ${type}; select set_config('request.jwt.claim.sub','${user}',false);`);
      try{return await callback()}finally{await db.exec('reset role')}
    };
    const teacher=async n=>(await scalar(`select md5('teacher-${n}')::uuid id`)).id;
    const student=async n=>(await scalar(`select md5('student-${n}')::uuid id`)).id;
    const owner=await teacher(1),reviewer=await teacher(2),stranger=await teacher(3),learner=await student(1);
    const pending=(await db.query("select s.* from submissions s join quests q on q.id=s.quest_id where q.section_id=1 and s.status='submitted' order by s.id limit 4")).rows;
    const review=(actor,id,decision='verified')=>db.query('select review_submission($1,$2,1,$3,$4) event_id',[actor,id,decision,'Checked at the library.']);

    await t.test('fixture contains 10 faculty, 20 sections, 600 students, 480 quests and 14,400 attempts',async()=>{
      assert.equal((await scalar("select count(*)::int n from profiles where role='teacher'")).n,10);
      assert.equal((await scalar('select count(*)::int n from sections')).n,20);
      assert.equal((await scalar("select count(*)::int n from profiles where role='student'")).n,600);
      assert.equal((await scalar('select count(*)::int n from quests')).n,480);
      assert.equal((await scalar('select count(*)::int n from submissions')).n,14400);
      assert.equal((await scalar("select count(*)::int n from submissions where status='submitted'")).n,4800);
    });
    await t.test('multi-class publishing is transactional, idempotent and owner-only with separate evidence records',async()=>{
      const classes=(await db.query("insert into sections(teacher_id,name) values($1,'QA-Publish-A'),($1,'QA-Publish-B') returning id",[owner])).rows.map(s=>s.id);
      const definition={title:'Evidence task',description:'Read and reflect',requirement:'Supply both types',draft:false,quest_slot:1,evidence_policy:{types:['image','link'],mode:'both',instructions:'Include the page number.'}};
      const request='11111111-1111-4111-8111-111111111111';
      const publish=(actor,key=request)=>db.query('select publish_task($1,$2,$3,$4) tasks',[actor,key,classes,definition]);
      const first=(await publish(owner)).rows[0].tasks;
      assert.equal(first.length,2);assert.notEqual(first[0].id,first[1].id);
      assert.deepEqual(first[0].evidence_policy,first[1].evidence_policy);
      assert.equal((await publish(owner)).rows[0].tasks.length,2);
      await db.query('update quests set title=$1 where id=$2',['Changed only in class A',first[0].id]);
      assert.equal((await db.query('select title from quests where id=$1',[first[1].id])).rows[0].title,'Evidence task');
      await assert.rejects(db.query('update quests set section_id=3 where id=$1',[first[0].id]),/belong/);
      await assert.rejects(publish(reviewer),/owned active classes/);
      await assert.rejects(publish(owner,'22222222-2222-4222-8222-222222222222'),/duplicate key/);
      assert.equal((await db.query('select count(*)::int n from task_publications')).rows[0].n,1);
      await db.query('insert into section_students(section_id,student_id) select unnest($1::bigint[]),$2',[classes,learner]);
      const submit=(quest,path,link)=>db.query("insert into submissions(student_id,quest_id,evidence_type,evidence,proof_link) values($1,$2,'image',$3,$4) returning id",[learner,quest,path,link]);
      await assert.rejects(submit(first[0].id,`${learner}/${first[0].id}/qa.jpg`,null),/requirements/);
      await assert.rejects(submit(first[0].id,'another-student/image.jpg','https://example.org/proof'),/belong/);
      await assert.rejects(submit(first[0].id,`${learner}/${first[0].id}/qa.jpg`,'javascript:alert(1)'),/valid proof URL/);
      await submit(first[0].id,`${learner}/${first[0].id}/qa.jpg`,'https://example.org/proof');
      await submit(first[1].id,`${learner}/${first[1].id}/qa.jpg`,'https://example.org/proof');
      assert.equal((await db.query('select count(*)::int n from submissions where quest_id=any($1)',[first.map(q=>q.id)])).rows[0].n,2);
      await db.query('delete from submissions where quest_id=any($1)',[first.map(q=>q.id)]);
      await db.query('delete from sections where id=any($1)',[classes]);
    });
    await t.test('reviewers can read granted classes but cannot edit quests or impersonate an RPC actor',async()=>{
      await asUser('authenticated',reviewer,async()=>{
        assert.equal((await scalar('select count(*)::int n from sections where id=1')).n,1);
        assert.equal((await db.query("update quests set title='Unauthorized edit' where section_id=1 returning id")).rows.length,0);
        await assert.rejects(db.query('delete from sections where id=1'),/permission denied/);
        await assert.rejects(db.query('delete from section_students where section_id=1'),/permission denied/);
        await assert.rejects(db.query('update sections set teacher_id=$1 where id=1',[reviewer]),/permission denied/);
        await assert.rejects(db.query('select * from section_join_codes where section_id=1'),/permission denied/);
        await assert.rejects(db.query('select * from section_reviewers'),/permission denied/);
        await assert.rejects(review(owner,pending[0].id),/permission denied/);
      });
      await asUser('authenticated',stranger,async()=>assert.equal((await scalar('select count(*)::int n from submissions where quest_id<=24')).n,0));
      await asUser('authenticated',learner,async()=>{
        assert.equal((await scalar('select count(*)::int n from submissions')).n,24);
        await assert.rejects(review(owner,pending[0].id),/permission denied/);
      });
    });
    await t.test('enrollment rejects a duplicate class and student pair',async()=>{
      await assert.rejects(db.query('insert into section_students(section_id,student_id) values(1,$1)',[learner]),{code:'23505'});
      const {rows}=await db.query('select count(*)::int count from section_students where section_id=1 and student_id=$1',[learner]);
      assert.equal(rows[0].count,1);
    });
    await t.test('server-paged workspace scopes 600 students and 14,400 attempts without sending evidence',async()=>{
      const coordinator=await teacher(10);
      await db.query('insert into section_reviewers(section_id,teacher_id,granted_by) select id,$1,teacher_id from sections where teacher_id<>$1',[coordinator]);
      const workspace=async(actor,mode='summary',section=null,scope='all',search='',page=1)=>(await db.query("select faculty_workspace($1,$2,$3,null,$4,$5,'all',null,null,null,'oldest',$6) result",[actor,section,scope,mode,search,page])).rows[0].result;
      const summary=await workspace(coordinator);
      assert.equal(summary.summary.total,600);
      assert.equal(summary.summary.possible,14400);
      assert.equal(summary.summary.pending,4800);
      assert.equal(summary.sections.length,20);
      assert.equal(summary.queue.length,5);
      assert.ok(summary.reviews.length<=13);
      assert.ok(JSON.stringify(summary).length<50000);
      assert.doesNotMatch(JSON.stringify(summary),/evidence|A course reflection/);
      const first=await workspace(coordinator,'reviews'),second=await workspace(coordinator,'reviews',null,'all','',2);
      assert.equal(first.total,14400);assert.equal(first.items.length,20);assert.equal(second.items.length,20);
      assert.ok(second.items.every(row=>!first.items.some(other=>other.id===row.id)));
      assert.equal((await workspace(coordinator,'reviews',null,'all','S-599')).total,24);
      assert.equal((await workspace(owner)).summary.total,60);
      assert.equal((await workspace(coordinator,'summary',null,'owned')).summary.total,60);
      assert.equal((await workspace(coordinator,'summary',null,'shared')).summary.total,540);
      await assert.rejects(workspace(stranger,'summary',1),/access denied/);
      await assert.rejects(workspace(learner),/faculty required/);
      await asUser('authenticated',reviewer,async()=>{
        await assert.rejects(workspace(reviewer),/permission denied/);
        await assert.rejects(db.query('select * from faculty_review_index limit 1'),/permission denied/);
      });
      const directory=(await db.query("select faculty_workspace($1,null,'all',null,'students','','all',null,null,null,'name',1) result",[coordinator])).rows[0].result;
      assert.equal(directory.total,600);assert.equal(directory.items.length,25);
      assert.equal(directory.items.find(row=>!row.owned)?.email,'');
      await db.query("update sections set academic_term='AY2026-2027 Term 1' where id=1");
      const term=(await db.query("select faculty_workspace($1,null,'all','AY2026-2027 Term 1') result",[coordinator])).rows[0].result;
      assert.equal(term.summary.total,30);assert.equal(term.summary.possible,720);
      await db.query("update sections set academic_term='' where id=1");
      await db.query('insert into section_students(section_id,student_id) values(2,$1)',[learner]);
      const duplicateEnrollment=await workspace(coordinator);
      assert.equal(duplicateEnrollment.summary.total,600);assert.equal(duplicateEnrollment.summary.possible,14424);
      await db.query('delete from section_students where section_id=2 and student_id=$1',[learner]);
    });
    await t.test('student review SQL groups before paging and keeps all explicit access boundaries',async()=>{
      const coordinator=await teacher(10),start=performance.now();
      const results=async(actor,view='students',size=20,page=1,search='',section=null)=>(await db.query('select faculty_review_workspace(p_actor=>$1,p_view=>$2,p_page_size=>$3,p_page=>$4,p_search=>$5,p_section=>$6) result',[actor,view,size,page,search,section])).rows[0].result;
      const first=await results(coordinator),second=await results(coordinator,'students',20,2);
      assert.equal(first.total,600);assert.equal(first.items.length,20);
      assert.equal(first.counts.all,14400);assert.equal(first.studentCounts.all,600);
      assert.equal(first.counts.pending,4800);assert.equal(first.studentCounts.pending,200);
      assert.equal(new Set(first.items.map(s=>s.id)).size,20);
      assert.ok(second.items.every(s=>!first.items.some(other=>other.id===s.id)));
      assert.ok(first.items.every(s=>s.pending+s.returned+s.verified===24));
      assert.doesNotMatch(JSON.stringify(first),/evidence|A course reflection/);
      assert.equal((await results(coordinator,'students',50)).items.length,50);
      assert.equal((await results(coordinator,'submissions',100)).items.length,100);
      assert.equal((await results(coordinator,'students',20,1,'S-599')).total,1);
      assert.equal((await results(owner)).total,60);
      await assert.rejects(results(stranger,'students',20,1,'',1),/access denied/);
      await assert.rejects(results(learner),/faculty required/);
      await assert.rejects(results(owner,'students',999),/Invalid review filters/);
      await asUser('authenticated',reviewer,()=>assert.rejects(results(reviewer),/permission denied/));
      await db.query('update auth.users set email=$1 where id=$2',['qa.learner@student.apc.edu.ph',learner]);
      assert.equal((await results(reviewer,'students',20,1,'qa.learner@student.apc.edu.ph')).total,1);
      assert.equal((await results(stranger,'students',20,1,'qa.learner@student.apc.edu.ph')).total,0);
      await db.query('insert into section_students(section_id,student_id) values(2,$1)',[learner]);
      await db.query("insert into submissions(student_id,quest_id,evidence_type,evidence) select $1,id,'text','Isolated test evidence' from quests where section_id=2 limit 1",[learner]);
      const multi=await results(coordinator,'students',20,1,'S-1');
      assert.equal(multi.items.find(s=>s.id===learner).contexts.length,2);
      assert.equal(multi.items.filter(s=>s.id===learner).length,1);
      await db.query('delete from submissions where student_id=$1 and quest_id in(select id from quests where section_id=2)',[learner]);
      await db.query('delete from section_students where section_id=2 and student_id=$1',[learner]);
      t.diagnostic(`Phase 3 SQL checks against 14,400 attempts: ${Math.round(performance.now()-start)}ms total in disposable PostgreSQL; not a Supabase latency measurement.`);
    });
    await t.test('unauthorized actors cannot review through the server RPC',async()=>{
      await asUser('service_role',stranger,async()=>{
        await assert.rejects(review(stranger,pending[0].id),/access denied/);
        await assert.rejects(review(learner,pending[0].id),/faculty required/);
      });
    });
    await t.test('cross-faculty decision writes audit attribution and owner notification atomically',async()=>{
      await asUser('service_role',reviewer,()=>review(reviewer,pending[0].id));
      const event=await scalar(`select * from review_events where submission_id=${pending[0].id}`);
      assert.equal(event.reviewer_id,reviewer);
      assert.equal(event.owner_id,owner);
      assert.equal(event.decision,'verified');
      assert.equal(event.reviewer_name,'Faculty 2');
      assert.equal((await scalar(`select recipient_id from faculty_notifications where event_id=${event.id}`)).recipient_id,owner);
      assert.equal((await scalar(`select status from submissions where id=${pending[0].id}`)).status,'verified');
      await asUser('service_role',reviewer,async()=>assert.rejects(db.query('update review_events set remarks=$1 where id=$2',['tamper',event.id]),/permission denied/));
    });
    await t.test('competing queued decisions produce exactly one result and one audit event',async()=>{
      const outcomes=await asUser('service_role',reviewer,()=>Promise.allSettled([review(reviewer,pending[1].id),review(owner,pending[1].id,'rejected')]));
      assert.equal(outcomes.filter(r=>r.status==='fulfilled').length,1);
      assert.equal(outcomes.filter(r=>r.status==='rejected').length,1);
      assert.equal((await scalar(`select count(*)::int n from review_events where submission_id=${pending[1].id}`)).n,1);
    });
    await t.test('audit insertion failure rolls back the decision',async()=>{
      await db.exec(`create function fail_audit() returns trigger language plpgsql as $$ begin raise exception 'audit unavailable'; end $$; create trigger fail_audit before insert on review_events for each row execute function fail_audit();`);
      await asUser('service_role',owner,async()=>assert.rejects(review(owner,pending[2].id),/audit unavailable/));
      assert.equal((await scalar(`select status from submissions where id=${pending[2].id}`)).status,'submitted');
      await db.exec('drop trigger fail_audit on review_events; drop function fail_audit();');
    });
    await t.test('returned work can be resubmitted once; superseded attempts cannot be reviewed',async()=>{
      await asUser('service_role',owner,()=>review(owner,pending[3].id,'rejected'));
      const work=pending[3];
      const insert=()=>db.query("insert into submissions(student_id,quest_id,evidence_type,evidence) values($1,$2,'text','Revised reflection') returning id",[work.student_id,work.quest_id]);
      await asUser('authenticated',work.student_id,async()=>{await insert();await assert.rejects(insert(),/pending or completed/)});
      await asUser('service_role',owner,async()=>assert.rejects(review(owner,work.id),/reviewed or superseded/));
    });
    await t.test('revoked and inactive faculty immediately lose review access',async()=>{
      await db.query('delete from section_reviewers where section_id=1 and teacher_id=$1',[reviewer]);
      await asUser('service_role',reviewer,async()=>assert.rejects(review(reviewer,pending[2].id),/access denied/));
      await db.query('update profiles set active=false where id=$1',[owner]);
      await asUser('service_role',owner,async()=>assert.rejects(review(owner,pending[2].id),/faculty required/));
      await db.query('update profiles set active=true where id=$1',[owner]);
    });
    await t.test('draft quests stay hidden from students and cannot accept evidence',async()=>{
      await db.query('update quests set active=false,draft=true where id=1');
      await asUser('authenticated',learner,async()=>{
        assert.equal((await scalar('select count(*)::int n from quests where id=1')).n,0);
        await assert.rejects(db.query("insert into submissions(student_id,quest_id,evidence_type,evidence) values($1,1,'text','Cannot submit a draft')",[learner]),/Active enrollment/);
      });
      await db.query('update quests set active=true,draft=false where id=1');
      await asUser('authenticated',learner,async()=>assert.equal((await scalar('select count(*)::int n from quests where id=1')).n,1));
    });
    await t.test('quest slots reject collisions in one class and can be reused in another',async()=>{
      await assert.rejects(db.query('update quests set quest_slot=2 where id=1'),{code:'23505'});
      assert.equal((await scalar('select count(distinct section_id)::int n from quests where quest_slot=2')).n,20);
    });
    await t.test('submission attempt identities cannot be forged by a direct client',async()=>{
      const rejected=(await db.query("select s.* from submissions s join quests q on q.id=s.quest_id where q.section_id=1 and s.status='rejected' and not exists(select 1 from submissions newer where newer.student_id=s.student_id and newer.quest_id=s.quest_id and newer.id>s.id) limit 1")).rows[0];
      const inserted=await asUser('authenticated',rejected.student_id,()=>db.query("insert into submissions(id,student_id,quest_id,evidence_type,evidence) values(9000000000000,$1,$2,'text','Revision') returning id",[rejected.student_id,rejected.quest_id]));
      assert.ok(Number(inserted.rows[0].id)<9000000000000);
      assert.ok(Number(inserted.rows[0].id)>Number(rejected.id));
    });
    await t.test('section names may recur in another academic term but not within the same term',async()=>{
      await db.query("insert into sections(teacher_id,name,academic_term) values($1,'Section 1','AY2027 Term 1')",[owner]);
      await assert.rejects(db.query("insert into sections(teacher_id,name,academic_term) values($1,'Section 1','AY2027 Term 1')",[owner]),/duplicate key/);
    });
    await t.test('verified titles require administrative writes and historical reviewer snapshots remain intact',async()=>{
      const before=(await db.query('select * from review_events where reviewer_id=$1 order by id limit 1',[reviewer])).rows[0];
      assert.ok(before.owner_name);assert.equal(before.attempt_number,1);
      await asUser('authenticated',reviewer,async()=>assert.rejects(db.query("update profiles set professional_title='Dr.',title_verified_at=now() where id=$1",[reviewer]),/permission denied/));
      await db.query("update profiles set name='María-José Reyes',professional_title='Dr.',title_verified_at=now() where id=$1",[reviewer]);
      assert.equal((await db.query('select faculty_display_name($1) name',[reviewer])).rows[0].name,'Dr. María-José Reyes');
      assert.equal((await db.query('select reviewer_name from review_events where id=$1',[before.id])).rows[0].reviewer_name,before.reviewer_name);
      assert.notEqual(before.reviewer_name,'Dr. María-José Reyes');
    });
    await t.test('campus access includes ungranted classes and keeps decisions atomic and attributed',async()=>{
      const campus=readFileSync(new URL('../supabase/campus-faculty-review-migration.sql',import.meta.url),'utf8');
      await db.exec(campus);
      await db.exec(campus);
      const scope=(await db.query('select faculty_review_catalog($1) data',[stranger])).rows[0].data;
      assert.ok(scope.some(section=>Number(section.id)===1));
      await assert.rejects(db.query('select faculty_review_catalog($1)',[learner]),{code:'42501'});
      await asUser('authenticated',stranger,async()=>{
        assert.equal((await scalar('select count(*)::int n from sections where id=1')).n,1);
        assert.equal((await scalar('select count(*)::int n from section_students where section_id=1')).n,30);
        await assert.rejects(db.query('delete from sections where id=1'),{code:'42501'});
        await assert.rejects(db.query('select faculty_review_catalog($1)',[owner]),{code:'42501'});
      });
      await asUser('authenticated',learner,async()=>{
        assert.equal((await scalar('select count(*)::int n from sections where id=20')).n,0);
      });
      const scoped=(await db.query("select faculty_workspace($1,1,'shared',null,'sections') data",[stranger])).rows[0].data;
      assert.equal(scoped.sections[0].owned,false);
      const attempt=(await db.query("select s.id from submissions s join quests q on q.id=s.quest_id where q.section_id=20 and s.status='submitted' limit 1")).rows[0];
      const sectionOwner=await teacher(10);
      const decisions=await Promise.allSettled([stranger,sectionOwner].map(actor=>db.query("select review_submission($1,$2,20,'verified','Checked.')",[actor,attempt.id])));
      assert.equal(decisions.filter(result=>result.status==='fulfilled').length,1);
      assert.equal(decisions.find(result=>result.status==='rejected').reason.code,'40001');
      const {rows}=await db.query('select reviewer_id,owner_id from review_events where submission_id=$1',[attempt.id]);
      assert.equal(rows.length,1);
      assert.equal(rows[0].owner_id,sectionOwner);
      assert.ok([stranger,sectionOwner].includes(rows[0].reviewer_id));
      await db.query('update profiles set active=false where id=$1',[stranger]);
      await assert.rejects(db.query('select faculty_review_catalog($1)',[stranger]),{code:'42501'});
      await asUser('authenticated',stranger,async()=>assert.equal((await scalar('select count(*)::int n from sections where id=20')).n,0));
    });
    await t.test('class deletion blocks pending registrations and keeps accounts and review snapshots',async()=>{
      const sectionOwner=await teacher(10),enrolledStudent=await student(600);
      await assert.rejects(db.query('select delete_owned_class($1,20)',[owner]),{code:'P0002'});
      await db.query("insert into pending_student_requests(section_id,student_id,name,email,student_number) values(20,$1,'Pending student','pending@student.apc.edu.ph','QA-123')",[learner]);
      await assert.rejects(db.query('select delete_owned_class($1,20)',[sectionOwner]),{code:'55000'});
      await db.query('delete from pending_student_requests where section_id=20');
      const eventCount=(await scalar('select count(*)::int n from review_events where section_id=20')).n;
      await db.query('select delete_owned_class($1,20)',[sectionOwner]);
      assert.equal((await scalar('select count(*)::int n from quests where section_id=20')).n,0);
      assert.equal((await scalar('select count(*)::int n from section_students where section_id=20')).n,0);
      assert.equal((await scalar('select count(*)::int n from review_events where section_id=20')).n,eventCount);
      assert.equal((await db.query('select active from profiles where id=$1',[enrolledStudent])).rows[0].active,true);
      assert.equal((await db.query('select count(*)::int n from auth.users where id=$1',[enrolledStudent])).rows[0].n,1);
    });
    await t.test('replace code is owner-only and a failed replacement leaves the current code active',async()=>{
      const first='RZ-ABC123-DEF456',second='RZ-ABC456-DEF789',hash='a'.repeat(64);
      await assert.rejects(db.query('select replace_owned_class_code($1,1,$2,$3)',[reviewer,first,hash]),{code:'P0002'});
      await db.query('select replace_owned_class_code($1,1,$2,$3)',[owner,first,hash]);
      await assert.rejects(db.query('select replace_owned_class_code($1,1,$2,$3)',[owner,second,hash]),{code:'23505'});
      assert.equal((await scalar('select code from section_join_codes where section_id=1 and revoked_at is null')).code,first);
      await db.query('select replace_owned_class_code($1,1,$2,$3)',[owner,second,'b'.repeat(64)]);
      assert.equal((await scalar('select code from section_join_codes where section_id=1 and revoked_at is null')).code,second);
      await assert.rejects(db.query("insert into section_join_codes(section_id,code,code_hash,created_by,expires_at) values(1,'RZ-111111-222222',$1,$2,'9999-12-31')",['c'.repeat(64),owner]),{code:'23505'});
      await asUser('authenticated',learner,async()=>{
        await assert.rejects(db.query('select code from section_join_codes'),{code:'42501'});
        await assert.rejects(db.query('select replace_owned_class_code($1,1,$2,$3)',[learner,first,'d'.repeat(64)]),{code:'42501'});
      });
    });
  } finally {await db.close()}
});
