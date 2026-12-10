import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {PGlite} from '@electric-sql/pglite';
import {readLeaderboard,leaderboardSettings,facultyLeaderboardAnswer} from '../src/server/leaderboard.mjs';

const owner='aaaaaaaa-0000-0000-0000-000000000001';
const colleague='aaaaaaaa-0000-0000-0000-000000000002';
const learner='bbbbbbbb-0000-0000-0000-000000000001';
const peer='bbbbbbbb-0000-0000-0000-000000000002';
const absent='bbbbbbbb-0000-0000-0000-000000000003';

test('authorized leaderboard rankings and settings use actual disposable PostgreSQL records',async t=>{
  const db=new PGlite();
  try{
    await db.exec(`create role anon;create role authenticated;create role service_role bypassrls;
      create schema auth;create table auth.users(id uuid primary key);
      create function auth.uid() returns uuid language sql stable as $$ select null::uuid $$;`);
    for(const file of ['schema.sql','collaborative-review-migration.sql','faculty-workspace-migration.sql','task-publishing-migration.sql','scholar-leaderboard-migration.sql','faculty-scholar-rankings-migration.sql','faculty-scholar-rankings-migration.sql']){
      await db.exec(readFileSync(new URL(`../supabase/${file}`,import.meta.url),'utf8'));
    }
    await db.exec(`insert into auth.users values('${owner}'),('${colleague}'),('${learner}'),('${peer}'),('${absent}');
      insert into profiles(id,name,role,student_number) values
        ('${owner}','Faculty Owner','teacher',null),('${colleague}','Faculty Colleague','teacher',null),
        ('${learner}','Ana Reyes','student','ID-ANA'),('${peer}','David Cruz','student','ID-DAVID'),('${absent}','Eli Santos','student','ID-ELI');
      insert into sections(teacher_id,name,academic_term) values
        ('${owner}','Section A','Term 1'),('${owner}','Section B','Term 1'),('${colleague}','Section C','Term 1'),
        ('${colleague}','Section D','Term 2'),('${owner}','Section E','Term 1');
      insert into section_students(section_id,student_id) values
        (1,'${learner}'),(1,'${peer}'),(3,'${absent}'),(4,'${absent}'),(2,'${learner}');
      insert into quests(id,section_id,quest_slot,title,description,requirement) select 100+s.id,s.id,1,'Read Rizal','Read an assigned work.','Reflection' from sections s;
      insert into quests(id,section_id,quest_slot,title,description,requirement,active,draft) values
        (200,1,2,'Archived quest','Archived instructions','Reflection',true,false),
        (201,5,2,'Different workload','Different instructions','Journal',true,false);
      insert into submissions(id,quest_id,student_id,evidence_type,evidence,status) values
        (1,101,'${learner}','text','Old evidence','rejected'),(2,101,'${learner}','text','Newer evidence','submitted'),
        (3,101,'${peer}','text','Completed work','verified'),(4,103,'${absent}','text','Completed work','verified'),
        (5,104,'${absent}','text','Completed work','verified'),(6,102,'${learner}','text','Waiting for review','submitted'),
        (7,200,'${learner}','text','Archived evidence','verified');
      update quests set active=false where id=200;
      select review_submission('${owner}',2,1,'verified','Checked evidence');`);
    const board=async(actor,scope,section=null,page=1,search='')=>(await db.query('select public.scholar_leaderboard($1,$2,$3,$4,$5) board',[actor,scope,section,page,search])).rows[0].board;
    const facultyBoard=async(actor,scope,section=null,page=1)=>(await db.query('select public.faculty_scholar_rankings($1,$2,$3,$4) board',[actor,scope,section,page])).rows[0].board;
    const settings=async(actor,section,visible=null,optIn=null)=>(await db.query('select public.scholar_leaderboard_settings($1,$2,$3,$4) settings',[actor,section,visible,optIn])).rows[0].settings;

    await t.test('hidden by default, private student progress survives and settings require ownership',async()=>{
      const hidden=await board(learner,'section',1);
      assert.equal(hidden.reason,'hidden');assert.deepEqual(hidden.rows,[]);
      assert.equal(hidden.personal.verified,1);assert.equal(hidden.personal.assigned,1);
      await assert.rejects(board(learner,'section',3),{code:'42501'});
      await assert.rejects(board(learner,'owned',1),{code:'42501'});
      await assert.rejects(settings(colleague,1,true,true),{code:'42501'});
      await assert.rejects(settings(learner,1,true,true),{code:'42501'});
      assert.deepEqual(await settings(owner,1,true,true),{visible:true,optIn:false,approved:false});
      await db.exec('set role authenticated');
      try{
        await assert.rejects(board(learner,'section',1),{code:'42501'});
        await assert.rejects(db.exec('select * from section_leaderboard_settings'),{code:'42501'});
      }finally{await db.exec('reset role');}
    });

    await t.test('ties, search, private fields, later attempts and verification corrections',async()=>{
      await assert.rejects(db.query('select review_submission($1,2,1,\'verified\',null)',[owner]),{code:'40001'});
      const visible=await board(learner,'section',1);
      assert.equal(visible.personal.rank,1);assert.equal(visible.total,2);
      assert.deepEqual(visible.rows.map(row=>row.rank),[1,1]);
      assert.deepEqual(visible.rows.map(row=>row.name).sort(),['David C.','You']);
      assert.doesNotMatch(JSON.stringify(visible),/ID-DAVID|David Cruz|student_id|evidence|feedback/);
      assert.equal((await board(learner,'section',1,1,'ID-DAVID')).total,0);
      assert.equal((await board(owner,'owned',1,1,'ID-DAVID')).rows[0].student_id,peer);
      await db.exec('update submissions set status=\'rejected\' where id=2');
      const corrected=await board(learner,'section',1);
      assert.equal(corrected.personal.verified,0);assert.equal(corrected.personal.rank,undefined);assert.equal(corrected.total,1);
      await db.exec('update submissions set status=\'verified\' where id=2');
    });

    await t.test('explicit grants, approved participation, term isolation and equivalent cohorts',async()=>{
      await assert.rejects(board(owner,'shared',3),{code:'42501'});
      await db.exec(`insert into section_reviewers(section_id,teacher_id,granted_by) values(3,'${owner}','${colleague}')`);
      assert.equal((await board(owner,'shared',3)).rows[0].student_id,absent);
      assert.deepEqual((await board(owner,'catalog')).sections.map(item=>item.id),[1,2,3,5]);
      const combined=await board(owner,'combined',1);
      assert.equal(combined.sections,2);assert.equal(combined.excluded,1);assert.equal(combined.total,2);
      assert.equal((await board(learner,'overall',1)).reason,'not-participating');
      await db.exec(`update section_leaderboard_settings set overall_approved=true where section_id=1;
        insert into section_leaderboard_settings(section_id,student_visible,overall_opt_in,overall_approved) values(3,true,true,true),(4,true,true,true)`);
      await settings(owner,1,true,true);
      const overall=await board(learner,'overall',1);
      assert.equal(overall.sections,2);assert.equal(overall.total,3);
      assert.deepEqual(overall.rows.map(row=>row.rank),[1,1,1]);
      const facultyOverall=await board(owner,'overall',1);
      assert.doesNotMatch(JSON.stringify(facultyOverall),/ID-ELI|Eli Santos|student_id/);
      await db.exec("update quests set description='Edited workload' where section_id=3");
      assert.equal((await board(learner,'overall',1)).reason,'no-cohort');
      await db.exec("update sections set active=false where id=3");
      await assert.rejects(board(owner,'shared',3),{code:'42501'});
    });

    await t.test('bounded pagination against 480 enrolled learners and 11,520 verified attempts',async()=>{
      await db.exec(`insert into auth.users select md5('large-learner-'||i)::uuid from generate_series(1,480)i;
        insert into profiles(id,name,role) select md5('large-learner-'||i)::uuid,'Learner '||lpad(i::text,3,'0'),'student' from generate_series(1,480)i;
        insert into section_students(section_id,student_id) select 5,md5('large-learner-'||i)::uuid from generate_series(1,480)i;
        insert into quests(id,section_id,quest_slot,title,description,requirement) select 1000+i,5,i,'Course quest','Assigned reading','Reflection' from generate_series(3,24)i;
        select setval(pg_get_serial_sequence('submissions','id'),1000);
        insert into submissions(student_id,quest_id,evidence_type,evidence,status)
        select e.student_id,q.id,'text','Verified course work','verified' from section_students e join quests q on q.section_id=e.section_id where e.section_id=5;
        analyze;`);
      const start=performance.now();
      const second=await board(owner,'owned',5,2);
      assert.equal(second.rows.length,20);assert.equal(second.total,480);assert.equal(second.podium.length,9);assert.equal(second.podiumTotal,480);
      assert.ok(second.rows.every(row=>row.rank===1&&row.verified===24));
      const overall=await facultyBoard(owner,'overall',null,25);
      assert.equal(overall.total,482);assert.equal(overall.rows.length,2);
      assert.equal(overall.rows.every(row=>row.rank===1),true);
      assert.deepEqual(overall.podium,[]);
      console.log(`Hall query on 480 learners and 11,520 attempts: ${Math.round(performance.now()-start)} ms in disposable PostgreSQL.`);
    });

    await t.test('faculty Overall covers authorized classes, deduplicates students, and ranks percentage across workloads',async()=>{
      const zero='bbbbbbbb-0000-0000-0000-000000000004',unassigned='bbbbbbbb-0000-0000-0000-000000000005';
      await db.exec(`update sections set active=true where id=3;
        insert into auth.users values('${zero}'),('${unassigned}');
        insert into profiles(id,name,student_number) values('${zero}','Zero Student','PRIVATE-ZERO'),('${unassigned}','No Assignments',null);
        insert into sections(teacher_id,name) values('${owner}','No work published');
        insert into section_students(section_id,student_id) values(1,'${zero}'),(6,'${unassigned}'),(5,'${learner}');
        insert into submissions(quest_id,student_id,evidence_type,evidence,status)
          values(105,'${learner}','text','Verified','verified'),(201,'${learner}','text','Verified','verified');`);
      const overall=await facultyBoard(owner,'overall');
      assert.equal(overall.total,485);
      assert.equal(overall.rows.find(row=>row.name==='Ana Reyes').section_name,'Section A');
      assert.doesNotMatch(JSON.stringify(overall),/student_id|student_number|PRIVATE-ZERO|Section D/);
      const last=await facultyBoard(owner,'overall',null,25);
      assert.equal(last.rows.find(row=>row.name==='Zero Student').completion,0);
      assert.equal(last.rows.find(row=>row.name==='No Assignments').completion,null);
      assert.equal(last.rows.find(row=>row.name==='No Assignments').rank,null);
      assert.equal(overall.summary.verified,11523);
      assert.equal(overall.summary.completion,99.8);
      assert.equal((await facultyBoard(owner,'shared',3)).rows[0].name,'Eli Santos');
      await db.exec('drop function public.faculty_display_name(uuid)');
      assert.equal((await facultyBoard(owner,'overall')).total,485);
      assert.equal((await facultyBoard(owner,'shared',3)).section.teacher_name,'Faculty Colleague');
      const catalog=await board(owner,'catalog');
      assert.equal(catalog.sections.find(item=>item.id===3).teacher_name,'Faculty Colleague');
      await assert.rejects(facultyBoard(owner,'shared',4),{code:'42501'});
      await assert.rejects(facultyBoard(learner,'overall'),{code:'42501'});
      await db.exec('set role authenticated');
      try { await assert.rejects(facultyBoard(owner,'overall'),{code:'42501'}); }
      finally { await db.exec('reset role'); }
    });
    await t.test('completion migration ranks points and recorded qualifying submission times without changing eligibility',async()=>{
      const migration=readFileSync(new URL('../supabase/scholar-ranking-completion-migration.sql',import.meta.url),'utf8');
      await db.exec(migration);
      await db.exec(migration);
      await db.exec(`update submissions set submitted_at='2025-01-03T00:00:00Z',reviewed_at='2025-02-01T00:00:00Z' where id=2;
        update submissions set submitted_at='2025-01-01T00:00:00Z',reviewed_at='2025-02-03T00:00:00Z' where id=3;
        update submissions set submitted_at='2024-01-01T00:00:00Z' where id in (1,7);`);
      const section=await facultyBoard(owner,'owned',1);
      assert.equal(section.rankingVersion,2);
      assert.deepEqual(section.rows.map(row=>[row.rank,row.name,row.points]),[
        [1,'David Cruz',1],[2,'Ana Reyes',1],[3,'Zero Student',0],
      ]);
      assert.equal(Date.parse(section.rows[1].completed_at),Date.parse('2025-01-03T00:00:00Z'));
      assert.equal(section.rows[2].completed_at,null,'no completion time is invented for zero points');
      const student=await board(learner,'section',1);
      assert.equal(student.personal.rank,2);
      assert.deepEqual(student.rows.map(row=>[row.rank,row.name,row.points]),[[1,'David C.',1],[2,'You',1]]);
      assert.doesNotMatch(JSON.stringify(student),/student_id|ID-DAVID|David Cruz/);
      assert.equal((await board(learner,'overall',1)).reason,'no-cohort');
      await db.exec("update quests set description='Read an assigned work.' where section_id=3");
      const studentOverall=await board(learner,'overall',1);
      assert.equal(studentOverall.sections,2,'different terms and nonparticipating classes stay excluded');
      assert.deepEqual(studentOverall.rows.map(row=>row.rank),[1,2,3]);
      await settings(owner,1,false,false);
      assert.equal((await board(learner,'section',1)).reason,'hidden');
      assert.equal((await board(learner,'overall',1)).reason,'not-participating');
      await settings(owner,1,true,true);
      await assert.rejects(facultyBoard(owner,'shared',4),{code:'42501'});
      await assert.rejects(facultyBoard(learner,'overall'),{code:'42501'});

      // Higher points beat a higher percentage across different workloads.
      const overall=await facultyBoard(owner,'overall',null,25);
      assert.deepEqual(overall.rows.map(row=>[row.name,row.points]),[
        ['Ana Reyes',2],['David Cruz',1],['Eli Santos',1],['Zero Student',0],['No Assignments',0],
      ]);
      assert.equal(overall.rows[0].section_name,'Section E');
      assert.equal(overall.rows[0].rank,481);
      assert.equal(overall.rows.at(-1).rank,null);
      assert.doesNotMatch(JSON.stringify(overall),/student_id|student_number|PRIVATE-ZERO|Section D/);
      assert.equal((await facultyBoard(owner,'overall')).total,485,'each eligible student appears once');

      // Equal recorded completion times remain tied, not alphabetically assigned ranks.
      await db.exec("update submissions set submitted_at='2025-01-01T00:00:00Z' where id=2");
      assert.deepEqual((await facultyBoard(owner,'owned',1)).rows.map(row=>row.rank),[1,1,3]);
      // A later pending attempt removes the older verified score; archived and draft work cannot count.
      await db.exec(`update submissions set status='rejected' where id=2;
        insert into submissions(quest_id,student_id,evidence_type,evidence,status,submitted_at)
        values(101,'${learner}','text','New pending attempt','submitted','2025-03-01T00:00:00Z');`);
      assert.equal((await facultyBoard(owner,'owned',1)).rows.find(row=>row.name==='Ana Reyes').points,0);
      await db.exec('update quests set draft=true,active=false where id=101');
      assert.ok((await facultyBoard(owner,'owned',1)).rows.every(row=>row.rank===null&&row.points===0));
      await db.exec('update quests set draft=false,active=true where id=101');
      await db.exec('set role authenticated');
      try{
        await assert.rejects(db.query('select * from public.scholar_scored_completion(array[1]::bigint[])'),{code:'42501'});
        await assert.rejects(facultyBoard(owner,'owned',1),{code:'42501'});
      }finally{await db.exec('reset role');}
    });
  }finally{await db.close();}
});

test('leaderboard API binds the actor and faculty help uses the same authorized reader',async()=>{
  const calls=[];
  const admin={rpc:async(name,args)=>{
    calls.push([name,args]);
    return {data:args.p_scope==='catalog'?{sections:[{id:1,name:'Section A',owned:true}]}:
      {section:{name:'Section A'},rows:[{rank:1,name:'Ana Reyes',points:4,verified:4,assigned:5}],total:1,pageSize:20,rankingVersion:2}};
  }};
  await assert.rejects(readLeaderboard(admin,{id:learner,role:'student'},new URLSearchParams('scope=combined')),error=>error.status===403);
  await assert.rejects(leaderboardSettings(admin,{id:learner,role:'student'},1,{visible:true,optIn:true}),error=>error.status===403);
  await readLeaderboard(admin,{id:learner,role:'student'},new URLSearchParams(`scope=section&section=1&actor=${owner}`));
  assert.equal(calls[0][1].p_actor,learner);
  const reply=await facultyLeaderboardAnswer(admin,{id:owner,role:'teacher'},{question:'Who is leading the leaderboard in this class?',page:{sectionId:1}},{contextKey:'test-context-key'});
  assert.match(reply.answer,/#1 — Ana Reyes — 4 points/);
  assert.deepEqual(calls[2],['faculty_scholar_rankings',{p_actor:owner,p_scope:'owned',p_section:1,p_page:1}]);
  await readLeaderboard(admin,{id:owner,role:'teacher'},new URLSearchParams('scope=overall&section=99'),{facultyRankings:true});
  assert.deepEqual(calls[3],['faculty_scholar_rankings',{p_actor:owner,p_scope:'overall',p_section:null,p_page:1}]);
});
