import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import vm from 'node:vm';

const server = readFileSync(new URL('../src/server/app.mjs', import.meta.url), 'utf8');
const client = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
const schema = readFileSync(new URL('../supabase/schema.sql', import.meta.url), 'utf8');

test('active join codes are validated by revocation rather than time', () => {
  const start = server.indexOf('async function validJoinCode(');
  const end = server.indexOf('async function handleApi(', start);
  const source = server.slice(start, end);

  assert.match(source, /is\('revoked_at',null\)/);
  assert.doesNotMatch(source, /expires_at|new Date\(\)/);
  assert.match(source, /invalid or has been revoked/);
});

test('new join codes remain compatible with the original required expiry column', () => {
  const start = server.indexOf('async function createStoredJoinCode(');
  const end = server.indexOf('function validatePassword(', start);
  const source = server.slice(start, end);

  assert.match(source, /9999-12-31T23:59:59\.999Z/);
  assert.doesNotMatch(source, /10\*24\*60\*60\*1000/);
});

test('one unrevoked join code is enforced for each section', () => {
  assert.match(schema, /unique index if not exists section_join_codes_one_active_per_section_idx on public\.section_join_codes\(section_id\) where revoked_at is null/);
});

test('student setup keeps class codes and faculty screens describe their lifetime', () => {
  assert.match(client, /account\.needsCode \? field\('code','Class invitation code'/);
  assert.match(client, /remains valid until you replace or revoke it/);
  assert.doesNotMatch(client, /Codes expire after 10 days|Create 10-day code|expire after 10 days/);
});

function codeStore(){
  const rows=[];let serial=0,rpcCalls=0;
  const admin={rpc:async()=>{rpcCalls++;throw new Error('Create must not replace');},from(table){
    assert.equal(table,'section_join_codes');let section;
    return {select(){return this;},eq(_key,id){section=id;return this;},is(){return this;},async maybeSingle(){return {data:rows.find(row=>row.section_id===section&&!row.revoked_at)||null};},async insert(row){
      if(rows.some(old=>old.code_hash===row.code_hash||old.section_id===row.section_id&&!old.revoked_at))return {error:{code:'23505'}};
      rows.push(row);return {error:null};
    }};
  }};
  const context=vm.createContext({admin,createJoinCode:()=>`RZ-${String(++serial).padStart(6,'0')}-ABCDEF`,hashJoinCode:code=>code,normalizeJoinCode:code=>code,Date,HttpError:class extends Error{constructor(status,message){super(message);this.status=status;}}});
  vm.runInContext(server.slice(server.indexOf('async function createStoredJoinCode('),server.indexOf('function validatePassword(')),context);
  return {rows,create:(section=1)=>context.createStoredJoinCode(section,'owner',false),rpcCalls:()=>rpcCalls};
}

test('creation reuses a persistent section code and concurrent creates cannot replace it',async()=>{
  const store=codeStore();
  const [first,second]=await Promise.all([store.create(),store.create()]);
  assert.equal(first.code,second.code);assert.equal((await store.create()).code,first.code);
  assert.equal(store.rows.length,1);assert.equal(store.rows[0].section_id,1);assert.equal(store.rows[0].created_by,'owner');assert.equal(store.rpcCalls(),0);
  assert.notEqual((await store.create(2)).code,first.code);assert.equal(store.rows.length,2);
  store.rows[0].revoked_at='2026-12-02';assert.notEqual((await store.create()).code,first.code);
});

test('create does not silently replace an unrecoverable legacy active code',async()=>{
  const store=codeStore();store.rows.push({section_id:1,code:null});
  await assert.rejects(store.create(),{status:409});assert.equal(store.rows.length,1);assert.equal(store.rpcCalls(),0);
});

test('join-code endpoint enforces teacher and ownership gates before reading or writing codes',async()=>{
  const start=server.indexOf('  const teacherJoinCodeMatch ='),end=server.indexOf('  const registrationRequestMatch =',start);
  const calls=[];
  const context=vm.createContext({HttpError:Error,parseBody:async req=>req.body||{},send:(_res,status,data)=>({status,data}),
    requireUser:async(req,role)=>{calls.push(role);if(req.role!==role)throw new Error('Faculty role required');return {id:'owner'};},
    requireOwnedSection:async(_id,section)=>{calls.push('owner');if(section!=='1')throw new Error('Owner required');return {id:1,name:'IT241'};},
    createStoredJoinCode:async(...args)=>{calls.push(args);return {code:'RZ-ABC123-DEF456'};},admin:{from(){throw new Error('Unauthorized database call');}}
  });
  vm.runInContext(`async function endpoint(req,path){const res={};${server.slice(start,end)}}`,context);
  for(const method of ['GET','POST','DELETE']){
    await assert.rejects(context.endpoint({method,role:'student'},'/api/teacher/sections/1/join-code'),/Faculty role/);
    await assert.rejects(context.endpoint({method,role:'teacher'},'/api/teacher/sections/3/join-code'),/Owner required/);
  }
  await context.endpoint({method:'POST',role:'teacher',body:{}},'/api/teacher/sections/1/join-code');assert.equal(calls.at(-1)[2],false);
  await context.endpoint({method:'POST',role:'teacher',body:{replace:true}},'/api/teacher/sections/1/join-code');assert.equal(calls.at(-1)[2],true);
});
