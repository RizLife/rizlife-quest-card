import test from 'node:test';
import assert from 'node:assert/strict';
import {facultyDisplayName} from '../src/server/faculty-name.mjs';
import {listActiveFaculty} from '../src/server/faculty.mjs';
import {workspaceParameters,facultyWorkspace} from '../src/server/workspace.mjs';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';

test('faculty discovery returns only IDs and display names of other active teachers',async()=>{
  const profiles=[
    {id:'caller',name:'Current faculty',role:'teacher',active:true},
    {id:'colleague',name:'Jordan Cruz',role:'teacher',active:true,student_number:'private'},
    {id:'inactive',name:'Inactive teacher',role:'teacher',active:false},
    {id:'student',name:'Student',role:'student',active:true}
  ];
  const admin={from(table){
    assert.equal(table,'profiles');
    let rows=profiles;
    return {
      select(){return this;},
      eq(field,value){rows=rows.filter(row=>row[field]===value);return this;},
      neq(field,value){rows=rows.filter(row=>row[field]!==value);return this;},
      order(){return this;},
      async range(){return {data:rows};}
    };
  }};
  assert.deepEqual(await listActiveFaculty(admin,'caller'),[{id:'colleague',name:'Jordan Cruz'}]);
});

test('faculty names use only explicitly verified titles and preserve international full names',()=>{
  const profile={name:'  María-José  Dela Cruz ',role:'teacher',professional_title:'Dr.'};
  assert.equal(facultyDisplayName(profile),'María-José Dela Cruz');
  assert.equal(facultyDisplayName({...profile,title_verified_at:'2026-12-01'}),'Dr. María-José Dela Cruz');
  assert.equal(facultyDisplayName({...profile,name:'Dr. María-José Dela Cruz',title_verified_at:'2026-12-01'}),'Dr. María-José Dela Cruz');
  assert.equal(facultyDisplayName({...profile,role:'student',title_verified_at:'2026-12-01'}),'María-José Dela Cruz');
});
test('workspace request parameters bind the actor to the session and reject malformed filters',()=>{
  const params=workspaceParameters('trusted-faculty',new URLSearchParams('actor=attacker&sectionId=12&access=shared&term=AY2026&search=Ana&page=2'),'reviews');
  assert.equal(params.p_actor,'trusted-faculty');assert.equal(params.p_section,12);assert.equal(params.p_access,'shared');assert.equal(params.p_page,2);
  for(const query of ['sectionId=-1','sectionId=1x','page=0','page=NaN','access=admin','owner=invalid','from=invalid','search='+('a'.repeat(201))]) {
    assert.throws(()=>workspaceParameters('faculty',new URLSearchParams(query)),/valid|Choose/);
  }
});
test('workspace errors distinguish permissions and invalid filters without exposing internals',async()=>{
  for(const [code,status] of [['42501',403],['22023',400]]) {
    await assert.rejects(facultyWorkspace({rpc:async()=>({error:{code,message:'Private internals'}})},'faculty',new URLSearchParams()),error=>error.status===status&&!error.message.includes('Private'));
  }
});
test('paged faculty requests deduplicate reads and reject stale search responses',async()=>{
  const pending=[];let renders=0;
  const state={user:{id:'faculty'},page:'reviews',sections:[],sectionId:'all',facultyScope:'all',academicTerm:'all',facultyPages:{},reviewSearch:'',reviewStatus:'pending',reviewSort:'oldest',reviewPage:1,reviewTeacher:'all',reviewFrom:'',reviewTo:''};
  const context=vm.createContext({state,Map,AbortController,URLSearchParams,console,route:()=>renders++,
    api:(path,options)=>new Promise(resolve=>pending.push({path,options,resolve}))});
  vm.runInContext(readFileSync(new URL('../public/teaching-workspace.js',import.meta.url),'utf8'),context);
  vm.runInContext(readFileSync(new URL('../public/faculty-pages.js',import.meta.url),'utf8'),context);
  vm.runInContext("facultyPage('reviews');facultyPage('reviews')",context);
  assert.equal(pending.length,1);
  state.reviewSearch='new';vm.runInContext("facultyPage('reviews')",context);
  assert.equal(pending.length,2);assert.equal(pending[0].options.signal.aborted,true);
  pending[0].resolve({items:[{id:'old'}],total:1,pageSize:20,page:1});
  pending[1].resolve({items:[{id:'new'}],total:1,pageSize:20,page:1});
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(renders,1);assert.equal(Object.values(state.facultyPages)[0].data.items[0].id,'new');
  vm.runInContext('invalidateFacultyPages()',context);assert.equal(Object.keys(state.facultyPages).length,0);
});
