import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import {PGlite} from '@electric-sql/pglite';
import {certificatePdf} from '../src/server/certificate-pdf.mjs';
import {signPublicVerificationToken,verifyPublicCertificate} from '../src/server/public-certificate-verification.mjs';
import {facultyAwardsAnswer,studentAwardsAnswer} from '../src/server/scholar-rewards.mjs';
import {Readable} from 'node:stream';

const owner='aaaaaaaa-0000-0000-0000-000000000001';
const colleague='aaaaaaaa-0000-0000-0000-000000000002';
const learner='bbbbbbbb-0000-0000-0000-000000000001';

test('verified progression, permission checks, finalized issuance, correction and immutable history',async()=>{
  const db=new PGlite();
  try{
    await db.exec(`create role anon;create role authenticated;create role service_role bypassrls;
      create schema auth;create table auth.users(id uuid primary key);
      create function auth.uid() returns uuid language sql stable as $$ select null::uuid $$;`);
    for(const file of ['schema','collaborative-review-migration','faculty-workspace-migration','task-publishing-migration',
      'scholar-leaderboard-migration','faculty-scholar-rankings-migration']){
      await db.exec(readFileSync(new URL(`../supabase/${file}.sql`,import.meta.url),'utf8'));
    }
    await db.exec(`insert into auth.users values ('${owner}'),('${colleague}'),('${learner}');
      insert into profiles(id,name,role) values ('${owner}','Professor Peña','teacher'),('${colleague}','Reviewer','teacher'),('${learner}','María Ana de los Santos-Reyes','student');
      insert into sections(teacher_id,name,academic_term) values ('${owner}','IT242','2026 Term 1');
      insert into section_students(section_id,student_id) values (1,'${learner}');
      insert into section_reviewers(section_id,teacher_id,granted_by) values (1,'${colleague}','${owner}');
      insert into quests(id,section_id,quest_slot,title,description,requirement)
      select n,1,n,'Read Rizal','Read an assigned work.','Reflection' from generate_series(1,23) n;
      insert into submissions(quest_id,student_id,evidence_type,evidence,status)
      select n,'${learner}','text','Existing evidence','verified' from generate_series(1,5) n;`);
    await db.exec(readFileSync(new URL('../supabase/scholar-rewards-migration.sql',import.meta.url),'utf8'));
    assert.equal((await db.query("select count(*)::int from submissions where evidence='Existing evidence'")).rows[0].count,5);
    const awards=async(action='read',frame=null)=>(await db.query('select scholar_student_rewards($1,$2,$3) as data',[learner,action,frame])).rows[0].data;
    const request=async(action,input,who=owner)=>(await db.query('select scholar_certificate_workspace($1,$2,$3) as data',[who,action,input])).rows[0].data;
    const catalog=async(who,action,input={})=>(await db.query('select scholar_catalog_manage($1,$2,$3) as data',[who,action,input])).rows[0].data;
    await assert.rejects(catalog(owner,'read'),{code:'42501'});
    await db.query('insert into scholar_catalog_managers values($1)',[colleague]);
    assert.equal((await catalog(colleague,'read')).frames.length,6);
    const edit={id:'gold',name:'Golden Reformist',description:'Ten verified quests in one class.',artwork:'silver',position:3,visible:true,available:true,milestone:1};
    await assert.rejects(catalog(owner,'frame',edit),{code:'42501'});
    await assert.rejects(catalog(learner,'frame',edit),{code:'42501'});
    await catalog(colleague,'frame',edit);
    assert.equal((await catalog(colleague,'read')).frames.find(item=>item.id==='gold').milestone,10);
    const recipients=[{section:1,student:learner}];
    assert.deepEqual((await awards()).frames.filter(frame=>frame.unlocked).map(frame=>frame.milestone),[0,5]);
    await assert.rejects(awards('equip','conqueror'),{code:'42501'});
    await assert.rejects(request('finalize',{section:1}),{code:'22023'});
    await db.exec(`insert into quests(id,section_id,quest_slot,title,description,requirement) values(24,1,24,'Final quest','Read an assigned work.','Reflection');
      insert into submissions(quest_id,student_id,evidence_type,evidence,status)
      select n,'${learner}','text','Evidence',case when n%2=0 then 'submitted' else 'rejected' end from generate_series(6,24) n;`);
    assert.equal((await awards()).progress[0].verified,5);
    await request('finalize',{section:1});
    await assert.rejects(request('issue',{recipients}),{code:'22023'});
    for(const count of [5,10,15,20,24]){
      await db.exec(`update submissions set status='verified' where student_id='${learner}' and quest_id<=${count};`);
      assert.equal(Math.max(...(await awards()).frames.filter(frame=>frame.unlocked).map(frame=>frame.milestone)),count);
    }
    assert.equal((await awards('equip','gold')).equipped,'gold');
    assert.equal((await awards()).equipped,'gold');
    const notices=await awards('claim');
    assert.equal(notices.frames.length,5);
    assert.equal(notices.unlockedFrames.find(item=>item.id==='gold').description,edit.description);
    assert.equal((await awards('claim')).frames.length,0);
    await catalog(colleague,'frame',{...edit,visible:false,available:false});
    assert.ok((await awards()).frames.some(item=>item.id==='gold'&&item.unlocked));
    const admin={rpc:async(name,args)=>{
      try{
        if(name==='scholar_student_rewards')return {data:await awards(args.p_action,args.p_frame)};
        if(name==='scholar_certificate_workspace')return {data:await request(args.p_action,args.p_input,args.p_actor)};
        throw new Error('Unexpected RPC');
      }catch(error){return {error};}
    }};
    assert.match(await studentAwardsAnswer(admin,{id:learner},'What frame have I equipped and what is my verified progress?'),/24 of 24.+Golden Reformist/);
    assert.match(await studentAwardsAnswer(admin,{id:learner},'Am I eligible for a certificate?'),/awaiting faculty issuance/);
    assert.match((await facultyAwardsAnswer(admin,{id:colleague},{question:'What is this student’s certificate status?',page:{sectionId:1,studentId:learner}})).answer,/24\/24.+awaiting/);
    await assert.rejects(facultyAwardsAnswer(admin,{id:colleague},{question:'What is this student’s certificate status?',page:{sectionId:9999,studentId:learner}}),{status:403});
    await assert.rejects(request('issue',{recipients},colleague),{code:'42501'});
    await assert.rejects(request('issue',{recipients},learner),{code:'42501'});
    assert.equal((await request('list',{section:1})).rows[0].eligible,true);
    assert.equal((await request('issue',{recipients})).issued,1);
    assert.deepEqual((await awards('claim')).awardNotices,[{kind:'issued',section:'IT242'}]);
    assert.match(await studentAwardsAnswer(admin,{id:learner},'Where can I download my certificate?'),/issued certificates are available/);
    await assert.rejects(request('issue',{recipients}),{code:'23505'});
    const original=(await awards()).certificates[0].id;
    const snapshot=await request('document',{id:original},learner);
    const token='cf'.repeat(32);
    const publish={id:original,displayName:'Approved Scholar',publicToken:token};
    const verifyPublic=async(value,bucket)=>(await db.query('select scholar_public_verify($1,$2) as data',[value,bucket])).rows[0].data;
    assert.equal(await verifyPublic(token,6),null);
    await assert.rejects(request('publish',publish,colleague),{code:'42501'});
    await request('publish',publish);
    assert.equal((await request('document',{id:original},learner)).public_token,token);
    assert.deepEqual(Object.keys(await verifyPublic(token,6)).sort(),['achievementTitle','certificateId','issuedAt','recipient','revoked'].sort());
    assert.equal((await verifyPublic(token,6)).recipient,'Approved Scholar');
    for(let i=0;i<20;i++)await verifyPublic(token,88);
    assert.deepEqual(await verifyPublic(token,88),{limited:true});
    await request('withdraw',{id:original});
    assert.equal(await verifyPublic(token,6),null);
    const rotated='de'.repeat(32);
    await request('publish',{...publish,publicToken:rotated});
    assert.equal(await verifyPublic(token,6),null);
    await db.exec(`update profiles set name='Corrected name' where id='${learner}'; update submissions set status='rejected' where quest_id=24;`);
    assert.equal((await request('list',{section:1})).history[0].needs_review,true);
    assert.equal((await request('document',{id:original},learner)).recipient,snapshot.recipient);
    assert.equal((await awards()).frames.at(-1).unlocked,true);
    await request('revoke',{id:original,reason:'Correct student name'});
    assert.equal((await verifyPublic(rotated,6)).revoked,true);
    assert.equal((await request('verify',{id:original},colleague)).revoked,true);
    await assert.rejects(request('document',{id:original},learner),{code:'22023'});
    await db.exec('update submissions set status=\'verified\' where quest_id=24;');
    await catalog(colleague,'badge',{id:'first',name:'Updated first badge',description:'Verified work',minimum_verified:24,minimum_percent:0,icon:'compass',position:1,visible:true,available:true});
    await catalog(colleague,'frame',{...edit,artwork:'royal'});
    const draft=await catalog(colleague,'template',{award_title:'The RizLife Conqueror',course_title:'Life and Works of Rizal',
      achievement:'Verified achievement',heading:'Completion Award',palette:'parchment'});
    assert.equal(draft.version,2);
    const frameData=(await db.query('select scholar_frame_map($1,array[$1]::uuid[]) data',[learner])).rows[0].data;
    assert.deepEqual(frameData.frames[learner],{id:'gold',artwork:'royal'});
    assert.ok(frameData.badges.some(badge=>badge.name==='Updated first badge'&&badge.earned));
    await assert.rejects(request('attestation',{section:1,enabled:true},colleague),{code:'42501'});
    await request('attestation',{section:1,enabled:true});
    const preview=await request('preview',{section:1,student:learner,template:2});
    assert.equal(preview.heading,'Completion Award');
    assert.equal(preview.id,undefined);
    assert.equal(preview.electronic_attestation,true);
    await catalog(colleague,'template-status',{id:2,available:true});
    await request('issue',{recipients});
    const history=(await request('list',{section:1})).history;
    assert.ok(history.some(item=>item.replaces===original&&item.recipient==='Corrected name'));
    const reissue=await request('document',{id:history.find(item=>item.replaces===original).id},learner);
    assert.equal(reissue.template_version,2);
    assert.equal(reissue.heading,'Completion Award');
    assert.equal(snapshot.heading,'Certificate of Completion');
    assert.equal((await request('verify',{id:original,recipient:snapshot.recipient},colleague)).recipientMatches,true);
    assert.equal((await request('verify',{id:original,recipient:'Wrong name'},colleague)).recipientMatches,false);
    await db.exec(`insert into sections(teacher_id,name,academic_term) select '${owner}','Section '||n,'2026 Term 2' from generate_series(2,4) n;
      insert into auth.users select ('bbbbbbbb-0000-0000-0000-'||lpad(n::text,12,'0'))::uuid from generate_series(2,26) n;
      insert into profiles(id,name,role) select id,'Scholar '||left(right(id::text,2),2),'student' from auth.users where id::text like 'bbbb%' and id<>'${learner}';
      insert into section_students(section_id,student_id) select 2+((right(id::text,2)::int)%3),id from profiles where role='student' and id<>'${learner}';
      insert into quests(id,section_id,quest_slot,title,description,requirement)
        select s*100+n,s,n,'Read Rizal','Read an assigned work.','Reflection' from generate_series(2,4) s cross join generate_series(1,24) n;
      insert into submissions(quest_id,student_id,evidence_type,evidence,status)
        select q.id,e.student_id,'text','Learner evidence','verified' from section_students e join quests q using(section_id) where e.section_id between 2 and 4;`);
    for(const section of [2,3,4])await request('finalize',{section});
    const {rows:batch}=await db.query('select section_id::int as section, student_id as student from section_students where section_id between 2 and 4');
    assert.equal((await db.query("select count(*)::int as count from scholar_award_notices where kind='eligible' and student_id<>$1",[learner])).rows[0].count,25);
    const started=performance.now();
    assert.equal((await request('issue',{recipients:batch})).issued,25);
    console.log(`25 certificates in 3 sections: ${Math.round(performance.now()-started)} ms in disposable PostgreSQL; zero PDFs generated`);
    await db.exec('set role authenticated');
    await assert.rejects(db.query('select * from scholar_certificates'),{code:'42501'});
    await assert.rejects(db.query('select scholar_student_rewards($1,$2,$3)',[learner,'equip','conqueror']),{code:'42501'});
    await assert.rejects(db.query('select scholar_public_verify($1,6)',[rotated]),{code:'42501'});
    await assert.rejects(db.query('select scholar_catalog_manage($1,$2,$3)',[colleague,'read',{}]),{code:'42501'});
  }finally{await db.close();}
});

test('anonymous route fails closed, rejects tampered links before the database and returns only approved fields',async()=>{
  const env={RIZLIFE_PUBLIC_CERTIFICATE_VERIFICATION:'true',RIZLIFE_CERTIFICATE_RATE_SECRET:'d1'.repeat(32),VERCEL:'1'};
  const token='aa'.repeat(32);
  const signed=signPublicVerificationToken(token,env);
  let calls=0;
  let data={certificateId:learner,recipient:'Approved Scholar',issuedAt:'2026-12-05T00:00:00Z',achievementTitle:'The RizLife Conqueror',
    revoked:false,studentNumber:'private',email:'private',feedback:'private'};
  const verify=async(value,config=env,method='POST')=>{
    const req=Object.assign(Readable.from([Buffer.from(JSON.stringify({token:value}))]),{
      method,headers:{'content-type':'application/json','x-vercel-forwarded-for':'2001:db8::1'}});
    const res={headers:{},setHeader(key,value){this.headers[key]=value;},writeHead(code,headers){this.code=code;Object.assign(this.headers,headers);},
      end(body){this.body=JSON.parse(body);}};
    await verifyPublicCertificate({req,res,env:config,admin:{rpc:async(name,args)=>{
      calls++;
      assert.equal(name,'scholar_public_verify');
      assert.equal(args.p_token,token);
      assert.ok(args.p_bucket>=0&&args.p_bucket<4096);
      return {data};
    }}});
    return res;
  };
  assert.equal((await verify(signed,{})).code,404);
  assert.equal((await verify(signed.slice(0,-1)+(signed.endsWith('a')?'b':'a'))).code,404);
  assert.equal((await verify(signed,env,'GET')).code,405);
  assert.equal(calls,0);
  const approved=await verify(signed);
  assert.equal(approved.code,200);
  assert.equal(approved.headers['cache-control'],'no-store');
  assert.equal(approved.headers['Referrer-Policy'],'no-referrer');
  assert.deepEqual(Object.keys(approved.body).sort(),['certificateId','recipient','issuedAt','achievementTitle','revoked','issuingInstitution'].sort());
  data={limited:true};
  const limited=await verify(signed);
  assert.equal(limited.code,429);
  assert.equal(limited.headers['Retry-After'],'60');
});

test('on-demand certificate PDF renders a compact landscape document and vector QR',async()=>{
  const row={template_version:1,recipient:'María Angélica de los Santos-Reyes y Villanueva',issuer:'Dr. José María Bautista de la Cruz',
    section_name:'IT242',term:'Academic Year 2026–2027 · Term 1',award_title:'The RizLife Conqueror',course_title:'Life and Works of Rizal',
    achievement:'Completed all 24 required quests with faculty verification.',issued_at:'2026-12-05T04:00:00Z',
    id:'aaaaaaaa-0000-0000-0000-000000000004'};
  const started=performance.now();
  const pdf=await certificatePdf(row,'https://rizlife-faculty.vercel.app/leaderboard/verify?certificate='+row.id);
  assert.equal(pdf.subarray(0,5).toString(),'%PDF-');
  assert.match(pdf.toString('latin1'),/\/Count 1\b/);
  assert.ok(pdf.length<50000);
  console.log(`Sample certificate: ${pdf.length} bytes, ${Math.round(performance.now()-started)} ms in this local test`);
});
