import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { setTimeout as delay } from 'node:timers/promises';
import test from 'node:test';

const tenant = '11111111-1111-4111-8111-111111111111';
const studentId = '22222222-2222-4222-8222-222222222222';
const sessionId = '33333333-3333-4333-8333-333333333333';
const subject = '44444444-4444-4444-8444-444444444444';
const teacherId = '55555555-5555-4555-8555-555555555555';
const studentEmail = 'qa.student@student.apc.edu.ph';
const student = {id:studentId,email:studentEmail,email_confirmed_at:'2026-01-01',identities:[{provider:'azure',identity_data:{
  iss:`https://login.microsoftonline.com/${tenant}/v2.0`,email:studentEmail,email_verified:true,
  custom_claims:{tid:tenant,oid:subject,xms_edov:true},
}}]};
const teacher = {id:teacherId,email:'qa.faculty@apc.edu.ph'};
const signInToken = (id, method) => `head.${Buffer.from(JSON.stringify({sub:id,session_id:sessionId,amr:[{method}]})).toString('base64url')}.sig`;
const studentToken = signInToken(studentId,'oauth');
const teacherToken = signInToken(teacherId,'password');
const legacyStudentToken = signInToken(studentId,'password');
const teacherOAuthToken = signInToken(teacherId,'oauth');

test('separate HTTP deployments enforce role and sign-in method at every entry point', async t => {
  let studentNumber = '2026-12345';
  let administrationGranted = false;
  let facultyActive = true;
  let adminReads = 0;
  const supabase = createServer(async (req,res) => {
    const url = new URL(req.url,'http://fixture');
    const reply = (status,data) => res.writeHead(status,{'content-type':'application/json'}).end(JSON.stringify(data));
    if(url.pathname==='/auth/v1/user'){
      const token=req.headers.authorization?.slice(7);
      if([studentToken,legacyStudentToken].includes(token)) return reply(200,student);
      if([teacherToken,teacherOAuthToken].includes(token)) return reply(200,teacher);
      return reply(401,{message:'Invalid session'});
    }
    if(url.pathname==='/auth/v1/token'){
      let json=''; for await(const chunk of req)json+=chunk;
      const input=JSON.parse(json);
      const isStudent=[studentEmail,'student-refresh'].includes(input.email||input.refresh_token);
      const accessToken=isStudent ? (input.refresh_token ? studentToken : legacyStudentToken) : teacherToken;
      return reply(200,{access_token:accessToken,expires_in:3600,refresh_token:isStudent?'student-refresh':'teacher-refresh',user:isStudent?student:teacher});
    }
    if(url.pathname==='/rest/v1/profiles'){
      const role=url.searchParams.get('id')===`eq.${studentId}`?'student':'teacher';
      const profile = {id:role==='student'?studentId:teacherId,role,name:'Test account',active:role==='student'||facultyActive,student_number:role==='student'?studentNumber:null};
      return reply(200,req.headers.accept?.includes('pgrst.object')?profile:[profile]);
    }
    if(url.pathname==='/rest/v1/student_microsoft_sessions'){
      if(req.method==='DELETE')return reply(200,[]);
      return reply(200,url.searchParams.get('id')===`eq.${sessionId}`?[{id:sessionId}]:[]);
    }
    if(url.pathname==='/rest/v1/rpc/complete_student_microsoft_setup')return reply(200,{status:'setup',needsCode:false});
    if(url.pathname==='/rest/v1/rpc/staff_administration_allowed')return reply(200,administrationGranted&&facultyActive);
    if(url.pathname==='/rest/v1/rpc/staff_administration_read'){
      adminReads++;
      return administrationGranted&&facultyActive
        ? reply(200,{students:1}) : reply(403,{code:'42501',message:'Administration access is required.'});
    }
    if(url.pathname==='/auth/v1/logout')return res.writeHead(204).end();
    return reply(404,{message:'Fixture route unavailable'});
  });
  supabase.listen(0,'127.0.0.1'); await once(supabase,'listening');
  t.after(()=>supabase.close());

  async function portal(mode) {
    const reserve = createServer().listen(0,'127.0.0.1'); await once(reserve,'listening');
    const port = reserve.address().port;
    await new Promise(resolve=>reserve.close(resolve));
    const origin = `http://localhost:${port}`;
    const child = spawn(process.execPath,['serve.mjs'],{env:{...process.env,PORT:String(port),APP_URL:origin,
      RIZLIFE_PORTAL:mode,RIZLIFE_STAFF_ADMIN_ENABLED:'true',MICROSOFT_STUDENT_SIGN_IN:'false',APC_MICROSOFT_TENANT_ID:'',
      SUPABASE_URL:`http://127.0.0.1:${supabase.address().port}`,SUPABASE_PUBLISHABLE_KEY:'fixture',SUPABASE_SECRET_KEY:'fixture',
    },stdio:'ignore',windowsHide:true});
    t.after(()=>child.kill());
    for(let i=0;i<80;i++){
      try {if((await fetch(`${origin}/api/auth/options`)).ok)return origin;} catch {}
      await delay(30);
    }
    assert.fail(`The ${mode} portal failed to start`);
  }

  const [studentOrigin,facultyOrigin,combinedOrigin] = await Promise.all(['student','faculty','combined'].map(portal));
  const get = (origin,path,token) => fetch(origin+path,{headers:token?{authorization:`Bearer ${token}`}:{}});
  const post = (origin,path,body,headers={}) => fetch(origin+path,{method:'POST',headers:{'content-type':'application/json',...headers},body:JSON.stringify(body)});
  assert.deepEqual(await (await get(studentOrigin,'/api/auth/options')).json(),{portal:'student',microsoftStudentSignIn:true});
  assert.deepEqual(await (await get(facultyOrigin,'/api/auth/options')).json(),{portal:'faculty',microsoftStudentSignIn:false});
  assert.deepEqual(await (await get(combinedOrigin,'/api/auth/options')).json(),{portal:'combined',microsoftStudentSignIn:false});
  assert.equal((await get(studentOrigin,'/reviews')).status,200);
  assert.equal((await get(studentOrigin,'/create-account')).status,200);
  assert.equal((await get(facultyOrigin,'/student-setup')).status,200);
  for(const path of ['/api/teacher/dashboard','/api/teacher/sections','/api/teacher/sections/1/join-code','/api/teacher/sections/1/students']){
    assert.equal((await get(studentOrigin,path,teacherToken)).status,404);
  }
  assert.equal((await post(studentOrigin,'/api/assistant',{role:'teacher'},{authorization:`Bearer ${teacherToken}`,'x-rizlife-portal':'faculty'})).status,404);
  for(const path of ['/api/login','/api/register','/api/invitations/session','/api/invitations/password']){
    assert.equal((await post(studentOrigin,path,{email:studentEmail})).status,404);
  }
  for(const path of ['/api/auth/microsoft/start','/api/auth/microsoft/callback','/api/auth/microsoft/setup','/api/student/card','/api/quests/1/submit','/api/join-codes/redeem']){
    assert.equal((await get(facultyOrigin,path,studentToken)).status,404);
  }
  assert.equal((await get(studentOrigin,'/api/me',studentToken)).status,200);
  assert.equal((await get(studentOrigin,'/api/me',teacherToken)).status,401);
  assert.equal((await get(facultyOrigin,'/api/me',studentToken)).status,401);
  assert.equal((await get(facultyOrigin,'/api/me',teacherToken)).status,200);
  assert.equal((await get(facultyOrigin,'/api/me',teacherOAuthToken)).status,401);
  assert.equal((await get(studentOrigin,'/api/me','expired')).status,401);
  assert.equal((await post(facultyOrigin,'/api/login',{email:studentEmail})).status,401);
  const teacherLogin=await post(facultyOrigin,'/api/login',{email:teacher.email,password:'fixture'});
  assert.equal(teacherLogin.status,200);
  assert.ok(teacherLogin.headers.getSetCookie().every(cookie=>/HttpOnly/i.test(cookie)&&! /\bdomain=/i.test(cookie)));
  assert.equal((await teacherLogin.json()).user.staffAdministration,undefined);
  assert.equal((await get(facultyOrigin,'/admin/classes',teacherToken)).status,403);
  assert.equal((await get(facultyOrigin,'/api/admin/classes',teacherToken)).status,403);
  assert.equal((await get(facultyOrigin,'/admin/classes')).status,401);
  assert.equal((await get(studentOrigin,'/admin/classes',studentToken)).status,404);
  assert.equal((await get(studentOrigin,'/api/admin/classes',studentToken)).status,404);
  assert.equal((await get(combinedOrigin,'/api/admin/overview',teacherToken)).status,404);
  administrationGranted=true;
  const session=await (await get(facultyOrigin,'/api/me',teacherToken)).json();
  assert.equal(session.user.staffAdministration,true);
  const administrationPage=await get(facultyOrigin,'/admin/classes',teacherToken);
  assert.equal(administrationPage.status,200);
  assert.match(administrationPage.headers.get('cache-control'),/no-store/);
  assert.deepEqual(await (await get(facultyOrigin,'/api/admin/overview',teacherToken)).json(),{students:1});
  const beforeHeartbeat=adminReads;
  const heartbeat=await get(facultyOrigin,'/api/admin/session',teacherToken);
  assert.deepEqual(await heartbeat.json(),{authorized:true});
  assert.match(heartbeat.headers.get('cache-control'),/no-store/);
  assert.equal(adminReads,beforeHeartbeat);
  assert.equal((await get(facultyOrigin,'/api/admin/session')).status,401);
  assert.equal((await get(studentOrigin,'/api/admin/session',studentToken)).status,404);
  assert.equal((await post(facultyOrigin,'/api/admin/session',{},{authorization:`Bearer ${teacherToken}`})).status,405);
  assert.equal((await post(facultyOrigin,'/api/admin/classes',{},{authorization:`Bearer ${teacherToken}`})).status,405);
  facultyActive=false;
  assert.equal((await get(facultyOrigin,'/api/admin/overview',teacherToken)).status,403);
  assert.equal((await get(facultyOrigin,'/api/admin/session',teacherToken)).status,403);
  facultyActive=true;
  administrationGranted=false;
  assert.equal((await get(facultyOrigin,'/api/admin/overview',teacherToken)).status,403);
  const revoked=await get(facultyOrigin,'/api/admin/session?actor='+teacherId,teacherToken);
  assert.equal(revoked.status,403);
  assert.match(revoked.headers.get('cache-control'),/no-store/);
  assert.equal((await post(studentOrigin,'/api/refresh',{refreshToken:'teacher-refresh'})).status,401);
  assert.equal((await post(facultyOrigin,'/api/refresh',{refreshToken:'student-refresh'})).status,401);
  assert.equal((await post(studentOrigin,'/api/refresh',{refreshToken:'student-refresh'})).status,200);
  studentNumber = null;
  assert.equal((await get(studentOrigin,'/api/me',studentToken)).status,409);
  const setup=await fetch(`${studentOrigin}/api/auth/microsoft/setup`,{headers:{cookie:`rizlife_access=${studentToken}`}});
  assert.equal(setup.status,200);
  assert.equal((await setup.json()).email,studentEmail);
  const logout=await post(studentOrigin,'/api/logout',{}, {cookie:`rizlife_access=${studentToken}`});
  assert.equal(logout.status,200);
  assert.ok(logout.headers.getSetCookie().every(cookie=>cookie.includes('Max-Age=0')));
});
