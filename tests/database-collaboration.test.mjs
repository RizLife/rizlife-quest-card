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
    await t.test('reviewers can read granted classes but cannot edit quests or impersonate an RPC actor',async()=>{
      await asUser('authenticated',reviewer,async()=>{
        assert.equal((await scalar('select count(*)::int n from sections where id=1')).n,1);
        assert.equal((await db.query("update quests set title='Unauthorized edit' where section_id=1 returning id")).rows.length,0);
        await assert.rejects(review(owner,pending[0].id),/permission denied/);
      });
      await asUser('authenticated',stranger,async()=>assert.equal((await scalar('select count(*)::int n from submissions where quest_id<=24')).n,0));
      await asUser('authenticated',learner,async()=>{
        assert.equal((await scalar('select count(*)::int n from submissions')).n,24);
        await assert.rejects(review(owner,pending[0].id),/permission denied/);
      });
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
  } finally {await db.close()}
});
