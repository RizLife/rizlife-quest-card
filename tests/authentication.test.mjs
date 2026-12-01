import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

const client = readFileSync(new URL('../public/app.js',import.meta.url),'utf8');
const server = readFileSync(new URL('../src/server/app.mjs',import.meta.url),'utf8');
const source = client.slice(client.indexOf('const registrationSteps ='),client.indexOf('function trustedInvitationUrl('));
const context = vm.createContext({});
vm.runInContext(source,context);
const valid = {'first-name':"María-José",'last-name':"Dela Cruz O'Neil",'middle-initial':'Ñ.','student-number':'APC 123 / A',email:'Student.Name@STUDENT.APC.EDU.PH',code:'rz-ab1234-cd5678',password:' StrongPass1 ',confirm:' StrongPass1 '};
const errors = (values,step=null) => {
  context.values = values;
  context.step = step;
  return JSON.parse(JSON.stringify(vm.runInContext('registrationErrors(values,step)',context)));
};

test('step validation preserves legitimate names and the existing free-form Student ID rule',()=>{
  assert.deepEqual(errors(valid),{});
  assert.deepEqual(errors({...valid,password:'',confirm:'',email:'',code:''},0),{});
  assert.equal(errors({...valid,'student-number':' '},0)['student-number'],'Student ID is required.');
  assert.ok(errors({...valid,'first-name':' '.repeat(5)},0)['first-name']);
  assert.ok(errors({...valid,'last-name':'a'.repeat(51)},0)['last-name']);
  assert.ok(errors({...valid,'middle-initial':'MM'},0)['middle-initial']);
});

test('enrollment validates only APC student email and the server join-code syntax',()=>{
  for (const email of ['student@apc.edu.ph','student@student.apc.edu.ph.evil','bad@@student.apc.edu.ph','']) assert.ok(errors({...valid,email},1).email);
  for (const code of ['RZ-ABC123-DEF45G','RZ-ABC123','']) assert.ok(errors({...valid,code},1).code);
  assert.deepEqual(errors({...valid,'first-name':'',password:'',confirm:''},1),{});
});

test('complete validation catches invalid earlier fields and confirmation mismatches',()=>{
  assert.ok(errors({...valid,email:'wrong@example.com'}).email);
  assert.ok(errors({...valid,confirm:'different'},2).confirm);
  assert.ok(errors({...valid,confirm:''},2).confirm);
  assert.deepEqual(errors({...valid,'first-name':'',email:''},2),{});
});

class HttpError extends Error { constructor(status,message){super(message);this.status=status;} }
const passwordContext = vm.createContext({HttpError,assertText:(value,label,max)=>{
  const text=String(value||'').trim();
  if (!text || text.length>max) throw new HttpError(400,`${label} is invalid.`);
  return text;
}});
vm.runInContext(server.slice(server.indexOf('function validatePassword('),server.indexOf('async function validJoinCode(')),passwordContext);

test('client password policy agrees with authoritative server policy, including whitespace preservation',()=>{
  for (const password of ['short1A','alllowercase1','ALLUPPERCASE1','NoNumbersHere','1234567890','Abcdefghi1',' StrongPass1 ','Abcdefgh1 ','A'.repeat(199)+'a1']) {
    passwordContext.password=password;
    const clientValid=!errors({...valid,password,confirm:password},2).password;
    if (clientValid) assert.equal(vm.runInContext('validatePassword(password)',passwordContext),password);
    else assert.throws(()=>vm.runInContext('validatePassword(password)',passwordContext));
  }
});

test('authentication errors redact backend details and explain approval and recoverable failures',()=>{
  for (const status of [400,401,403,404,409,429,500,undefined]) {
    context.error={status,message:'PRIVATE database internals'};
    for (const registration of [false,true]) {
      context.registration=registration;
      const message=vm.runInContext('authRequestError(error,registration)',context);
      assert.doesNotMatch(message,/PRIVATE/);
      assert.ok(message.length>10);
    }
  }
  context.error={status:403};
  assert.match(vm.runInContext('authRequestError(error)',context),/teacher approval/);
});

test('registration still fixes student role, inactive profile, and pending request before success',()=>{
  const route=server.slice(server.indexOf("path === '/api/register'"),server.indexOf("path === '/api/login'"));
  assert.match(route,/role:'student',active:false/);
  assert.match(route,/pending_student_requests/);
  assert.match(route,/validJoinCode\(body.code\)/);
  assert.match(route,/limitAuthentication\(req\)/);
  assert.match(route,/email.endsWith\('@student.apc.edu.ph'\)/);
  assert.match(route,/deleteUser\(created.user.id\)/);
  assert.match(route,/201,\{pending:true/);
  const login=server.slice(server.indexOf("path === '/api/login'"),server.indexOf("path === '/api/invitations/session'"));
  assert.ok(login.indexOf('if (!profile?.active)')<login.indexOf('sessionCookies(data.session)'));
});
