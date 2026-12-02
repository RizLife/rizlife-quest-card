import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import vm from 'node:vm';
import { manualEnrollmentFields } from '../src/server/validation.mjs';

const server = readFileSync(new URL('../src/server/app.mjs', import.meta.url), 'utf8');
const client = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');

function registrationName(body) {
  const start = server.indexOf('function studentRegistrationName(');
  const end = server.indexOf('async function createStoredJoinCode(', start);
  class HttpError extends Error { constructor(status, message) { super(message); this.status = status; } }
  const requiredText = (value, label, max) => {
    const text = String(value || '').trim();
    if (!text) throw new HttpError(400, `${label} is required.`);
    if (text.length > max) throw new HttpError(400, `${label} is too long.`);
    return text;
  };
  const context = vm.createContext({ HttpError, assertText:requiredText, body });
  vm.runInContext(server.slice(start, end), context);
  return vm.runInContext('studentRegistrationName(body)', context);
}

test('student registration creates the official display name from separate fields', () => {
  assert.equal(registrationName({firstName:'  Dominik  ',middleInitial:'c',lastName:' Carreon '}),'Dominik C. Carreon');
  assert.equal(registrationName({firstName:'Jared Christian',middleInitial:'',lastName:'Gatchalian'}),'Jared Christian Gatchalian');
});

test('student registration rejects an invalid middle initial', () => {
  assert.throws(() => registrationName({firstName:'Juan',middleInitial:'MM',lastName:'Rizal'}), /Middle initial must be one letter/);
});

test('create account keeps teacher approval and all required enrollment fields', () => {
  const context = vm.createContext({
    app:{innerHTML:''}, icons:{check:'',clock:''},
    document:{querySelector:()=>({addEventListener(){},focus(){}})},
    window:{scrollTo(){}}, escapeHtml:value=>String(value)
  });
  vm.runInContext(client.slice(client.indexOf('const registrationSteps ='),client.indexOf('function trustedInvitationUrl(')),context);
  vm.runInContext('registrationPage()',context);
  const markup = context.app.innerHTML;
  for (const id of ['register-first-name','register-middle-initial','register-last-name','register-email','register-student-number','register-code','register-password','register-confirm']) {
    assert.match(markup, new RegExp(`id="${id}"`));
  }
  assert.match(markup, /Your teacher will review your registration/);
  assert.match(markup, /hidden disabled/);
  vm.runInContext('registrationPendingPage("Rizal studies")',context);
  assert.match(context.app.innerHTML, /Pending teacher approval/);
});
test('manual enrollment requires a student ID and accepts legitimate Unicode names',()=>{
  const fields={firstName:'María José',middleName:'Dela Cruz',lastName:'O’Neil-Santos',studentNumber:'2026-00001',email:'Name@Student.APC.edu.ph'};
  assert.deepEqual(manualEnrollmentFields(fields),{name:'María José Dela Cruz O’Neil-Santos',studentNumber:'2026-00001',email:'name@student.apc.edu.ph'});
  assert.equal(manualEnrollmentFields({...fields,middleName:''}).name,'María José O’Neil-Santos');
  for(const [key,value] of [['firstName',''],['lastName','123'],['studentNumber',' '],['email','person@apc.edu.ph'],['email','person@student.apc.edu.ph.example']]){
    assert.throws(()=>manualEnrollmentFields({...fields,[key]:value}),{status:400});
  }
});
