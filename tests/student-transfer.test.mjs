import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {randomUUID} from 'node:crypto';
import {Readable} from 'node:stream';
import {test} from 'node:test';
import vm from 'node:vm';
import {PGlite} from '@electric-sql/pglite';
import {studentTransferRequest} from '../src/server/student-transfer.mjs';
import {reusableEvidence} from '../src/server/evidence-storage.mjs';

const owner='aaaaaaaa-0000-4000-8000-000000000001';
const other='aaaaaaaa-0000-4000-8000-000000000002';
const student='bbbbbbbb-0000-4000-8000-000000000001';
const peer='bbbbbbbb-0000-4000-8000-000000000002';
const sql=name=>readFileSync(new URL(`../supabase/${name}.sql`,import.meta.url),'utf8');

test('section transfers preserve real work and rankings, audit changes, and enforce enrollment ownership atomically',async t=>{
  const db=new PGlite();t.after(()=>db.close());
  await db.exec(`create role anon;create role authenticated;create role service_role bypassrls;create role supabase_auth_admin;
    create schema auth;create schema storage;
    create table auth.users(id uuid primary key,email text,email_confirmed_at timestamptz);
    create table auth.sessions(id uuid primary key,user_id uuid references auth.users(id));
    create table auth.identities(user_id uuid references auth.users(id),provider text,identity_data jsonb);
    create function auth.uid() returns uuid language sql stable as $$select null::uuid$$;
    create function auth.jwt() returns jsonb language sql stable as $$select '{}'::jsonb$$;
    create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
    create table storage.objects(bucket_id text,name text,created_at timestamptz default now(),metadata jsonb);
    alter table storage.objects enable row level security;`);
  for(const name of ['schema','collaborative-review-migration','faculty-workspace-migration','task-publishing-migration',
    'student-review-workspace-migration','campus-faculty-review-migration','scholar-leaderboard-migration',
    'faculty-scholar-rankings-migration','scholar-rewards-migration','storage-migration','student-microsoft-auth-migration',
    'intelligent-enrollment-migration','evidence-storage-safety-migration','academic-lifecycle-migration',
    'single-current-class-migration','scholar-ranking-completion-migration'])await db.exec(sql(name));
  await db.query('insert into auth.users(id) values($1),($2),($3),($4)',[owner,other,student,peer]);
  await db.query(`insert into profiles(id,name,role) values($1,'Faculty Owner','teacher'),($2,'Other Faculty','teacher'),
    ($3,'Transferred Student','student'),($4,'Peer Student','student')`,[owner,other,student,peer]);
  await db.exec("insert into academic_terms(label,ends_at) values('Current term','2099-01-01'),('Different term','2099-02-01')");
  await db.query(`insert into sections(id,teacher_id,name,academic_term,term_id) values
    (1,$1,'Section A','Term 1',1),(2,$1,'IT252','Term 1',1),(3,$2,'Shared section','Term 1',1),
    (4,$1,'Different term','Term 2',2),(5,$1,'IT245','Term 1',1),(6,$1,'IT242','Term 1',1)`,[owner,other]);
  await db.query('insert into section_reviewers(section_id,teacher_id,granted_by) values(1,$1,$2),(3,$2,$1)',[other,owner]);
  await db.query('insert into section_students(section_id,student_id) values(1,$1),(2,$2)',[student,peer]);
  await db.exec(`insert into quests(id,section_id,quest_slot,title,description,requirement)
    select s.id*10+slot,s.id,slot,'Quest '||slot,'Matching instructions','Evidence' from sections s cross join generate_series(1,4) slot;
    update quests set description='A different assignment' where section_id=5;`);
  const image=`${student}/13/retained.png`;
  await db.query("insert into storage.objects(bucket_id,name) values('submission-evidence',$1)",[image]);
  const insert=async(quest,type,evidence,status,at,who=student)=>(await db.query(`insert into submissions
    (quest_id,student_id,evidence_type,evidence,status,submitted_at,reviewed_at,reviewed_by,feedback)
    values($1,$2,$3,$4,$5,$6,'2025-03-01',$7,'Original feedback') returning id`,[quest,who,type,evidence,status,at,owner])).rows[0].id;
  await insert(11,'text','Earlier attempt','rejected','2025-01-01');
  const verified=await insert(11,'text','Verified work','verified','2025-01-02');
  const pending=await insert(12,'link','https://example.test/work','submitted','2025-01-03');
  const returned=await insert(13,'image',image,'rejected','2025-01-04');
  await insert(14,'text','Archived work','verified','2025-01-05');
  await insert(21,'text','Peer work','verified','2025-01-03',peer);
  await db.exec('update quests set active=false where quest_slot=4');
  await db.query(`insert into review_events(submission_id,section_id,student_id,quest_id,reviewer_id,owner_id,
    reviewer_name,student_name,section_name,quest_title,decision,remarks)
    values($1,1,$2,11,$3,$3,'Faculty Owner','Transferred Student','Section A','Quest 1','verified','Original review')`,[verified,student,owner]);
  await db.query(`insert into scholar_certificates(student_id,issuer_id,section_id,recipient,issuer,section_name,term,
    template_version,award_title,course_title,achievement,verification_origin,finalized_signature,evidence_snapshot)
    values($1,$2,1,'Transferred Student','Faculty Owner','Section A','Term 1',1,'Award','Course','Completed',
    'https://example.test','original-signature','[]')`,[student,owner]);
  const value=async(query,args=[])=>(await db.query(query,args)).rows[0].value;
  const options=(actor=owner,source=1)=>value('select student_section_transfer_options($1,$2,$3) value',[actor,source,student]);
  const transfer=(target=2,key=randomUUID(),actor=owner,source=1,reason='Correct roster')=>value(
    'select student_section_transfer($1,$2,$3,$4,$5,$6) value',[actor,source,target,student,key,reason]);
  const work=async()=> (await db.query('select * from submissions where student_id=$1 order by id',[student])).rows;
  const memberships=async()=> (await db.query('select * from section_students where student_id=$1 order by section_id',[student])).rows;
  const score=section=>value('select to_jsonb(c) value from scholar_scored_completion(array[$1]::bigint[],$2) c',[section,student]);
  const board=section=>value("select faculty_scholar_rankings($1,'owned',$2,1) value",[owner,section]);
  const beforeWork=await work(),beforeMembership=await memberships(),beforeScore=await score(1);
  const beforeReviews=(await db.query('select * from review_events')).rows;
  const beforeAwards=(await db.query('select * from scholar_certificates')).rows;
  // Legacy pending requests outside the transfer are not the actor's to change.
  await db.exec('alter table pending_student_requests disable trigger a0_single_current_request');
  await db.query(`insert into pending_student_requests(section_id,student_id,name,email,student_number,status)
    values(3,$1,'Transferred Student','fixture@student.apc.edu.ph','FIXTURE-123','pending')`,[student]);
  await db.exec('alter table pending_student_requests enable trigger a0_single_current_request');
  await db.exec(sql('student-section-transfer-migration'));
  await db.exec(sql('student-section-transfer-migration'));

  await t.test('migration and options preserve data; shared review access does not grant enrollment edits',async()=>{
    assert.deepEqual(await work(),beforeWork);assert.deepEqual(await memberships(),beforeMembership);
    const choices=await options();
    assert.equal(choices.current.name,'Section A');
    assert.equal(choices.targets.find(x=>x.id===2).reason,null);
    assert.match(choices.targets.find(x=>x.id===4).reason,/same academic term/);
    assert.match(choices.targets.find(x=>x.id===5).reason,/must match/);
    assert.ok(!choices.targets.some(x=>x.id===3));
    await assert.rejects(options(other),{code:'42501'});
    await assert.rejects(options(student),{code:'42501'});
    await assert.rejects(transfer(3),{code:'42501'});
    for(const role of ['authenticated','anon']){
      await db.exec(`set role ${role}`);
      try{await assert.rejects(options(),{code:'42501'});await assert.rejects(transfer(),{code:'42501'});
        await assert.rejects(db.exec('select * from student_section_transfers'),{code:'42501'});}
      finally{await db.exec('reset role');}
    }
  });

  await t.test('conflicting work, different terms, holds, and duplicate membership fail without changing anything',async()=>{
    await assert.rejects(transfer(4),{code:'40001'});await assert.rejects(transfer(5),{code:'40001'});
    await db.query("insert into academic_holds(section_id,student_id,reason) values(1,$1,'Preserve academic records')",[student]);
    await assert.rejects(transfer(),/academic hold/);
    await db.exec('update academic_holds set released_at=now()');
    // Simulate a legacy duplicate membership; the current-class guard normally prevents it.
    await db.exec('alter table section_students disable trigger a0_single_current_membership');
    await db.query('insert into section_students(section_id,student_id) values(2,$1)',[student]);
    await db.exec('alter table section_students enable trigger a0_single_current_membership');
    await assert.rejects(transfer(),/already enrolled/);
    await insert(22,'text','Conflicting old destination work','rejected','2025-01-01');
    await db.query('delete from section_students where section_id=2 and student_id=$1',[student]);
    await assert.rejects(transfer(),/destination already has work/);
    await db.query('delete from submissions where quest_id=22 and student_id=$1',[student]);
    assert.deepEqual(await work(),beforeWork);assert.deepEqual(await memberships(),beforeMembership);
    assert.equal(await value('select count(*)::int value from student_section_transfers'),0);
  });

  await t.test('an audit failure rolls back membership and all submission mappings',async()=>{
    await db.exec(`create function fail_transfer_audit() returns trigger language plpgsql as $$begin
      if new.action='section_transferred' then raise exception 'Fixture audit failure'; end if;return new;end$$;
      create trigger fixture_audit_failure before insert on enrollment_audit for each row execute function fail_transfer_audit();`);
    await assert.rejects(transfer(),/Fixture audit failure/);
    assert.deepEqual(await work(),beforeWork);assert.deepEqual(await memberships(),beforeMembership);
    assert.equal(await value('select count(*)::int value from student_section_transfer_work'),0);
    await db.exec('drop trigger fixture_audit_failure on enrollment_audit');
  });

  const key=randomUUID();
  await t.test('successful move preserves every attempt, point and timestamp and refreshes both section rankings',async()=>{
    const result=await transfer(2,key);
    assert.equal(result.sectionId,2);
    const after=await work();
    assert.deepEqual(after.map(row=>({...row,quest_id:row.quest_id-10})),beforeWork);
    assert.deepEqual(await memberships(),[{...beforeMembership[0],section_id:2}]);
    assert.deepEqual(await score(2),{...beforeScore,section_id:2});
    assert.ok(!(await board(1)).rows.some(row=>row.student_id===student));
    const ranking=await board(2);
    assert.deepEqual(ranking.rows.map(row=>[row.name,row.points,row.rank]),[['Transferred Student',1,1],['Peer Student',1,2]]);
    assert.deepEqual((await db.query('select * from review_events')).rows,beforeReviews);
    assert.deepEqual((await db.query('select * from scholar_certificates')).rows,beforeAwards);
    assert.equal(await value('select count(*)::int value from student_section_transfer_work'),beforeWork.length);
    const audit=await value("select to_jsonb(a) value from enrollment_audit a where action='section_transferred'");
    assert.equal(audit.actor,owner);assert.equal(audit.student_id,student);assert.equal(audit.detail.fromSection,1);
    assert.equal(audit.detail.toSection,2);assert.ok(audit.created_at);
    const history=(await options(owner,2)).history[0];
    assert.equal(history.actor_name,'Faculty Owner');assert.equal(history.from_name,'Section A');assert.equal(history.to_name,'IT252');
    assert.ok(history.created_at);assert.equal(history.reason,'Correct roster');
    assert.equal(await value('select status value from pending_student_requests where section_id=3 and student_id=$1',[student]),'pending');
  });

  await t.test('retries are idempotent and a stale transfer cannot move the student again',async()=>{
    const results=await Promise.all([transfer(2,key),transfer(2,key)]);
    assert.ok(results.every(row=>row.replayed));
    assert.equal(await value('select count(*)::int value from student_section_transfers'),1);
    await assert.rejects(transfer(),{code:'40001'});
    await assert.rejects(transfer(6,key),{code:'40001'});
    await assert.rejects(db.query('insert into section_students(section_id,student_id) values(2,$1)',[student]),{code:'23505'});
  });

  await t.test('transferred images remain reusable only for the same student and current quest',async()=>{
    assert.equal(await value('select student_transfer_evidence($1,23,$2) value',[student,image]),true);
    assert.equal(await value('select student_transfer_evidence($1,23,$2) value',[peer,image]),false);
    assert.equal(await value('select student_transfer_evidence($1,22,$2) value',[student,image]),false);
    const admin={from:()=>({select(){return this;},eq(){return this;},async maybeSingle(){return {data:{evidence:image,evidence_type:'image'}};}}),
      rpc:async(name,args)=>({data:await value('select student_transfer_evidence($1,$2,$3) value',[args.p_student,args.p_quest,args.p_path])}),
      storage:{from:()=>({info:async()=>({data:{}})})}};
    assert.equal(await reusableEvidence(admin,student,23,returned),image);
    await assert.rejects(reusableEvidence(admin,peer,23,returned),{status:403});
    await insert(23,'image',image,'submitted','2025-01-06');
    await assert.rejects(insert(22,'image',image,'submitted','2025-01-06',peer),{code:'42501'});
    await db.query("select review_submission($1,$2,2,'verified','Reviewed in destination')",[owner,pending]);
    assert.equal((await score(2)).verified,2);
    // A further transfer carries the full chain and permits evidence reuse there.
    await transfer(6,randomUUID(),owner,2);
    assert.equal(await value('select student_transfer_evidence($1,63,$2) value',[student,image]),true);
    await assert.rejects(transfer(2,key),{code:'40001'});
  });

  await t.test('IT242 to IT245 with different quests preserves history and ranked credit, then enforces destination evidence rules',async()=>{
    await db.exec(sql('student-section-transfer-flexible-migration'));
    await db.exec(sql('student-section-transfer-flexible-migration'));
    await db.exec("update quests set evidence_policy='{\"mode\":\"either\",\"types\":[\"link\"]}' where id=51");
    const choices=await options(owner,6),destination=choices.targets.find(x=>x.id===5);
    assert.equal(destination.reason,null);assert.match(destination.warning,/different quests/);
    assert.match(choices.targets.find(x=>x.id===3).reason,/own both/);
    assert.match(choices.targets.find(x=>x.id===4).reason,/same academic term/);
    const original=await work(),originalScore=await score(6),originalMembership=await memberships();
    await assert.rejects(transfer(5,randomUUID(),owner,6),/acknowledged/);
    await assert.rejects(value('select student_section_transfer($1,6,5,$2,$3,$4,$5) value',[owner,student,randomUUID(),'Correction','stale']),/Assignments changed/);
    const moveKey=randomUUID();
    const result=await value('select student_section_transfer($1,6,5,$2,$3,$4,$5) value',[owner,student,moveKey,'Wrong section',destination.cardVersion]);
    assert.equal(result.sectionName,'IT245');
    assert.deepEqual(await work(),original);
    assert.deepEqual(await memberships(),[{...originalMembership[0],section_id:5}]);
    const movedScore=await score(5);
    assert.equal(movedScore.verified,originalScore.verified);assert.equal(movedScore.completed_at,originalScore.completed_at);
    assert.ok(!(await board(6)).rows.some(x=>x.student_id===student));
    assert.equal((await board(5)).rows.find(x=>x.student_id===student).points,originalScore.verified);
    const replay=await value('select student_section_transfer($1,6,5,$2,$3,$4,$5) value',[owner,student,moveKey,'Wrong section',destination.cardVersion]);
    assert.equal(replay.replayed,true);
    await assert.rejects(insert(51,'text','Old evidence style','submitted','2025-04-01'),/requirements|configured evidence/);
    await insert(51,'link','https://example.test/new-work','verified','2025-04-01');
    assert.equal((await score(5)).verified,originalScore.verified+1);
    assert.equal(new Date((await score(5)).completed_at).toISOString(),new Date('2025-04-01').toISOString());
    const audit=await value("select to_jsonb(a) value from enrollment_audit a where detail->>'reason'='Wrong section'");
    assert.equal(audit.actor,owner);assert.equal(audit.detail.matchingQuests,false);assert.ok(audit.created_at);
    assert.equal(audit.detail.preservedPoints,originalScore.verified);
    // Historic source work is listed explicitly; IT252 remains available.
    const nextOptions=await options(owner,5);
    assert.match(nextOptions.targets.find(x=>x.id===6).reason,/already has work/);
    assert.equal(nextOptions.targets.find(x=>x.id===2).reason,null);
    await value('select student_section_transfer($1,5,2,$2,$3,$4,$5) value',[owner,student,randomUUID(),'Second correction',nextOptions.targets.find(x=>x.id===2).cardVersion]);
    assert.equal((await score(2)).verified,originalScore.verified+1);
    assert.ok(!(await board(5)).rows.some(x=>x.student_id===student));
  });
});

test('transfer HTTP routes bind the actor, validate inputs, honor paused writes, and report failures',async()=>{
  const calls=[];let fault;
  const admin={rpc:async(name,args)=>{calls.push({name,args});return fault?{error:fault}:{data:{ok:true}};}};
  const run=async(method='GET',body={},requireUser=async()=>({id:owner,role:'teacher'}))=>{
    const req=Readable.from([Buffer.from(JSON.stringify(body))]);req.method=method;
    const res={writeHead(code,headers){this.code=code;this.headers=headers;},end(text){this.data=JSON.parse(text);}};
    await studentTransferRequest({req,res,url:new URL(`https://local.test/api/teacher/sections/1/students/${student}/transfer`),admin,requireUser});
    return res;
  };
  assert.equal((await run()).code,200);
  const body={sectionId:2,requestKey:randomUUID(),reason:'Correction',actor:other,student:peer};
  await run('POST',body);
  assert.equal(calls.at(-1).args.p_actor,owner);assert.equal(calls.at(-1).args.p_student,student);
  assert.equal(calls.at(-1).args.p_source,1);assert.equal(calls.at(-1).args.p_target,2);
  for(const invalid of [{...body,sectionId:1},{...body,sectionId:'2'},{...body,requestKey:'invalid'},{...body,reason:'x'.repeat(501)}])
    await assert.rejects(run('POST',invalid),{status:400});
  await assert.rejects(run('GET',{},async()=>{throw Object.assign(new Error('Denied'),{status:403});}),{status:403});
  const original=process.env.ENROLLMENT_WRITES_ENABLED;
  process.env.ENROLLMENT_WRITES_ENABLED='false';
  try{await assert.rejects(run('POST',body),{status:503});}finally{if(original===undefined)delete process.env.ENROLLMENT_WRITES_ENABLED;else process.env.ENROLLMENT_WRITES_ENABLED=original;}
  for(const [code,status] of [['42501',403],['40001',409],['23505',409],['PGRST202',503],['40P01',409]]){
    fault={code,message:'Fixture failure'};await assert.rejects(run('POST',body),{status});
  }
});

test('Edit section UI suppresses duplicate saves, retains retry keys, and invalidates lists and rankings',async()=>{
  let resolveSave,writes=0,invalidated=0,rankings=0,loaded=0,closed=0,published=0,toast='';
  const payloads=[],error={textContent:'',focus(){}};
  const form={attrs:{},elements:{section:{value:'2'},reason:{value:'Correction'}},
    getAttribute(key){return this.attrs[key];},setAttribute(key,value){this.attrs[key]=value;},querySelector(){return error;}};
  const layer={isConnected:true};
  const context=vm.createContext({crypto:{randomUUID},state:{user:{id:owner,role:'teacher'},sections:[{id:1,owned:true}]},
    escapeHtml:text=>String(text).replaceAll('<','&lt;'),
    api:async(path,request)=>{writes++;payloads.push(JSON.parse(request.body));return new Promise(resolve=>{resolveSave=resolve;});},
    enrollmentBusy(){},invalidateFacultyPages(){invalidated++;},resetLeaderboard(){rankings++;},resetEnrollmentWorkspace(){},
    closeModal(){closed++;layer.isConnected=false;},publishLiveChange(){published++;},showToast(text){toast=text;},loadData:async()=>{loaded++;},
    classFlowLocation:()=>({}),appRoute:{hash:'#class'},classFlowUrl:()=>'',});
  vm.runInContext(readFileSync(new URL('../public/student-transfer.js',import.meta.url),'utf8'),context);
  assert.match(context.studentSectionAction({id:student},{id:1,owned:true}),/Edit section/);
  assert.equal(context.studentSectionAction({id:student},{id:1,owned:false}),'');
  const event={preventDefault(){},currentTarget:form},options={layer,actor:owner,path:'/transfer',studentId:student,eligible:[{id:2}]};
  const save=context.saveStudentSection(event,options);
  await context.saveStudentSection(event,options);
  assert.equal(writes,1);
  resolveSave({sectionId:2,sectionName:'Section B'});await save;
  assert.equal(invalidated,1);assert.equal(rankings,1);assert.equal(loaded,1);assert.equal(closed,1);assert.equal(published,1);
  assert.match(toast,/Section changed to Section B/);
  layer.isConnected=true;form.setAttribute('aria-busy','false');
  context.api=async(path,request)=>{payloads.push(JSON.parse(request.body));throw new Error('Please retry');};
  await context.saveStudentSection(event,options);await context.saveStudentSection(event,options);
  assert.equal(payloads[0].requestKey,payloads[1].requestKey);assert.equal(payloads[1].requestKey,payloads[2].requestKey);
  assert.equal(error.textContent,'Please retry');assert.equal(form.getAttribute('aria-busy'),'false');
  form.elements.section.value='99';await context.saveStudentSection(event,options);
  assert.match(error.textContent,/available destination/);assert.equal(payloads.length,3);
});
