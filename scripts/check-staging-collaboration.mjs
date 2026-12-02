// Real integration checks only. Never creates accounts, grants, classes or evidence.
import 'dotenv/config';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {createClient} from '@supabase/supabase-js';
const required=['SUPABASE_URL','SUPABASE_PUBLISHABLE_KEY','SUPABASE_SECRET_KEY','RIZLIFE_QA_PROJECT_URL','RIZLIFE_QA_ENVIRONMENT','RIZLIFE_QA_OWNER_EMAIL','RIZLIFE_QA_OWNER_PASSWORD','RIZLIFE_QA_REVIEWER_EMAIL','RIZLIFE_QA_REVIEWER_PASSWORD','RIZLIFE_QA_STUDENT_EMAIL','RIZLIFE_QA_STUDENT_PASSWORD','RIZLIFE_QA_SHARED_SECTION_ID','RIZLIFE_QA_PRIVATE_SECTION_ID'];
const missing=required.filter(key=>!process.env[key]);
if(missing.length){console.log(JSON.stringify({status:'BLOCKED',reason:'Development/staging configuration and dedicated accounts are required.',missing}));process.exit(2);}
assert.ok(['development','staging'].includes(process.env.RIZLIFE_QA_ENVIRONMENT),'A production environment is forbidden.');
assert.equal(process.env.SUPABASE_URL.replace(/\/$/,''),process.env.RIZLIFE_QA_PROJECT_URL.replace(/\/$/,''),'Project must match the explicitly designated QA project.');
const port=8877,base=`http://127.0.0.1:${port}`,results=[];
Object.assign(process.env,{PORT:String(port),APP_URL:base,NODE_ENV:'test'});
const {handleRequest}=await import('../src/server/app.mjs');
const server=createServer(handleRequest);
const call=async(cookie,path,{method='GET',body,status=200}={})=>{
  const response=await fetch(base+'/api'+path,{method,headers:{cookie:cookie||'',origin:base,'content-type':'application/json'},...(body?{body:JSON.stringify(body)}:{})});
  assert.equal(response.status,status,`${method} ${path.split('?')[0]}: unexpected HTTP status`);
  return {data:await response.json(),cookies:response.headers.getSetCookie().map(value=>value.split(';')[0]).join('; ')};
};
const login=async kind=>{
  const prefix=`RIZLIFE_QA_${kind.toUpperCase()}`;
  const {cookies}=await call('','/login',{method:'POST',body:{email:process.env[prefix+'_EMAIL'],password:process.env[prefix+'_PASSWORD']}});
  const {data}=await call(cookies,'/me');return {cookie:cookies,user:data.user};
};
try {
  await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(port,'127.0.0.1',resolve);});
  const owner=await login('owner'),reviewer=await login('reviewer'),student=await login('student');
  assert.equal(owner.user.role,'teacher');assert.equal(reviewer.user.role,'teacher');assert.notEqual(owner.user.id,reviewer.user.id);assert.equal(student.user.role,'student');
  results.push('Three real Auth sessions resolve to their active database roles.');
  const shared=Number(process.env.RIZLIFE_QA_SHARED_SECTION_ID),privateSection=Number(process.env.RIZLIFE_QA_PRIVATE_SECTION_ID);
  assert.ok(Number.isSafeInteger(shared)&&shared>0&&Number.isSafeInteger(privateSection)&&privateSection>0);
  const {data:access}=await call(reviewer.cookie,'/teacher/sections');
  const section=access.sections.find(s=>Number(s.id)===shared);
  assert.ok(section&&!section.owned&&section.teacher_id===owner.user.id,'The dedicated active class must be visible to another faculty member.');
  const admin=createClient(process.env.SUPABASE_URL,process.env.SUPABASE_SECRET_KEY,{auth:{persistSession:false,autoRefreshToken:false}});
  const {data:catalog,error:catalogError}=await admin.rpc('faculty_review_catalog',{p_actor:reviewer.user.id});
  if(catalogError)throw Error('Apply the campus faculty review migration in the designated QA database first.');
  assert.ok(catalog.some(item=>Number(item.id)===shared));
  assert.ok(!access.sections.some(s=>Number(s.id)===privateSection));
  results.push('Faculty can discover other active classes; the inactive fixture is excluded.');
  const scope=`access=shared&facultyId=${owner.user.id}&sectionId=${shared}`;
  const {data:summary}=await call(reviewer.cookie,'/teacher/dashboard?'+scope);
  const {data:directory}=await call(reviewer.cookie,'/teacher/directory?'+scope);
  assert.equal(summary.summary.total,directory.total);assert.equal(summary.sections.length,1);
  const {data:groups}=await call(reviewer.cookie,'/teacher/review-students?'+scope+'&status=all');
  assert.equal(new Set(groups.items.map(s=>s.id)).size,groups.items.length);
  const {data:quests}=await call(reviewer.cookie,`/teacher/quests?sectionId=${shared}`);
  assert.ok(quests.quests.every(q=>Number(q.section_id)===shared));
  const {data:detail}=await call(reviewer.cookie,`/teacher/review-students/${student.user.id}?${scope}`);
  assert.ok(detail.sections.every(s=>Number(s.id)===shared));assert.equal(detail.student.id,student.user.id);
  assert.ok(detail.quests.every(q=>!q.submission||!('evidence' in q.submission)));
  const search=encodeURIComponent(detail.student.student_number||detail.student.name);
  const {data:searchResult}=await call(reviewer.cookie,`/teacher/review-students?access=all&status=all&search=${search}`);
  assert.ok(searchResult.items.some(s=>s.id===student.user.id));
  results.push('Live scoped metrics, student grouping, quests and global authorized student search agree.');
  await call(reviewer.cookie,`/teacher/dashboard?sectionId=${privateSection}`,{status:403});
  await call(reviewer.cookie,`/teacher/sections/${shared}/join-code`,{status:404});
  for(const path of ['/teacher/sections','/teacher/review-students','/teacher/quests?sectionId='+shared])await call(student.cookie,path,{status:403});
  results.push('Inactive-class access, shared invitation-code access and student faculty-operation probes are denied.');
  const submissionId=Number(process.env.RIZLIFE_QA_SUBMISSION_ID||0);
  if(process.env.RIZLIFE_QA_WRITE==='review-dedicated-fixture') {
    assert.ok(Number.isSafeInteger(submissionId)&&submissionId>0,'A dedicated pending submission ID is required.');
    assert.match(section.name,/^QA-/,'Writes require a section explicitly labeled QA-.');
    assert.match(detail.student.student_number||'',/^QA-/,'Writes require a student ID explicitly labeled QA-.');
    for(const account of [owner,reviewer,student]){const {data,error}=await admin.auth.admin.getUserById(account.user.id);if(error)throw Error('Cannot confirm dedicated QA account.');assert.equal(data.user?.app_metadata?.rizlife_qa,true,'Every account must already be marked as dedicated QA by an administrator.');}
    const pending=detail.quests.find(q=>Number(q.submission?.id)===submissionId);
    assert.equal(pending?.submission?.status,'submitted','Only the explicitly selected pending test attempt may change.');
    await call(reviewer.cookie,`/teacher/submissions/${submissionId}`); // Inspect evidence via the real private delivery path.
    await call(reviewer.cookie,`/teacher/submissions/${submissionId}`,{method:'PATCH',body:{sectionId:shared,status:'verified',feedback:'Dedicated staging QA verification.'}});
    const {data:decision}=await call(reviewer.cookie,`/teacher/submissions/${submissionId}`);
    assert.equal(decision.submission.reviewed_by,reviewer.user.id);assert.equal(decision.submission.teacher_id,owner.user.id);
    const {data:card}=await call(student.cookie,'/student/card');
    assert.equal(card.quests.find(q=>Number(q.id)===Number(pending.id))?.submission?.status,'verified');
    const {data:ownerSummary}=await call(owner.cookie,`/teacher/dashboard?sectionId=${shared}`);
    assert.ok(ownerSummary.reviewNotifications.some(n=>Number(n.event?.submission_id)===submissionId&&n.event?.reviewer_id===reviewer.user.id));
    results.push('Dedicated staging decision records the actual reviewer, updates the student and notifies the assigned faculty.');
  } else results.push('NOT VERIFIED: review write, resulting student progress and assigned-faculty notification. Dedicated write gate is disabled.');
  console.log(JSON.stringify({status:'PASSED_CONFIGURED_CHECKS',environment:process.env.RIZLIFE_QA_ENVIRONMENT,liveSupabase:true,academicWritePerformed:process.env.RIZLIFE_QA_WRITE==='review-dedicated-fixture',results},null,2));
} catch(error) {console.error(JSON.stringify({status:'FAILED',reason:error?.code?'Backend integration failed.':error.message,completed:results}));process.exitCode=1;}
finally {server.closeAllConnections();await new Promise(resolve=>server.close(resolve));}
