import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
import {facultyWorkspace} from '../src/server/workspace.mjs';

const sections=[
  {id:1,teacher_id:'a',teacher_name:'Faculty A',owned:true,academic_term:'Term A',studentCount:25},
  {id:2,teacher_id:'a',teacher_name:'Faculty A',owned:true,academic_term:'Term B',studentCount:20},
  {id:3,teacher_id:'b',teacher_name:'Faculty B',owned:false,academic_term:'Term A',studentCount:30,pendingReviews:3},
  {id:4,teacher_id:'b',teacher_name:'Faculty B',owned:false,academic_term:'Term A',studentCount:10,pendingReviews:1},
  {id:5,teacher_id:'b',teacher_name:'Faculty B',owned:false,academic_term:'Term B',studentCount:15},
  {id:6,teacher_id:'c',teacher_name:'Faculty C',owned:false,academic_term:'Term A',studentCount:12}
].map(section=>({...section,name:`Section ${section.id}`}));
function workspace(selection={}) {
  const state={facultyScope:'owned',academicTerm:'all',assignedFacultyId:'all',sectionId:'all',user:{id:'a'},sections,...selection};
  const context=vm.createContext({state,URLSearchParams,Map,AbortController,icons:{tasks:'',people:'',check:''},initials:name=>name.split(' ').map(n=>n[0]).join(''),escapeHtml:value=>String(value).replaceAll('<','&lt;').replaceAll('"','&quot;')});
  runClient(readFileSync(new URL('../public/teaching-workspace.js',import.meta.url),'utf8'),context);
  const run=expression=>JSON.parse(JSON.stringify(runClient(expression,context)));
  return {state,context,run};
}
test('teaching state validates term, faculty and dependent section as a single selection',()=>{
  const {run,state}=workspace({facultyScope:'shared',academicTerm:'Term A',assignedFacultyId:'b',sectionId:3});
  assert.deepEqual(run('teachingSelection(state.sections,state)'),{facultyScope:'shared',academicTerm:'Term A',assignedFacultyId:'b',sectionId:3});
  state.academicTerm='Term B';
  assert.deepEqual(run('teachingSelection(state.sections,state)'),{facultyScope:'shared',academicTerm:'Term B',assignedFacultyId:'b',sectionId:'all'});
  state.assignedFacultyId='c';
  assert.equal(run('teachingSelection(state.sections,state)').assignedFacultyId,'all');
  state.facultyScope='owned';state.sectionId=3;
  assert.equal(run('teachingSelection(state.sections,state)').sectionId,'all');
  state.academicTerm='Unavailable term';assert.equal(run('teachingSelection(state.sections,state)').academicTerm,'all');
});
test('faculty options derive only authorized shared owners and term-scoped counts',()=>{
  const {run}=workspace({facultyScope:'shared',academicTerm:'Term A'});
  assert.deepEqual(run('teachingFacultyOptions()'),[{id:'b',name:'Faculty B',sections:2,enrollments:40},{id:'c',name:'Faculty C',sections:1,enrollments:12}]);
});
test('owned workspace omits faculty control and has no All-sections primary choice',()=>{
  const {run}=workspace();const html=run('facultyScopeControls()');
  assert.match(html,/My classes/);assert.match(html,/Shared classes/);assert.match(html,/All my classes/);
  assert.doesNotMatch(html,/Assigned faculty|Faculty access scope|Other authorized sections/);
});
test('section options and summary follow assigned faculty and preserve aggregate shared search',()=>{
  const {run,state}=workspace({facultyScope:'shared',academicTerm:'Term A',assignedFacultyId:'b',sectionId:3});
  assert.deepEqual(run('facultySections().map(s=>s.id)'),[3,4]);
  assert.equal(run('facultyScopeLabel()'),'Shared classes · Faculty B · Section 3');
  assert.match(run('facultyScopeControls()'),/All classes for this faculty/);
  state.assignedFacultyId='all';state.sectionId='all';assert.deepEqual(run('facultySections().map(s=>s.id)'),[3,4,6]);
  assert.equal(run('facultyScopeLabel()'),'Shared classes · All shared faculty');
});
test('global review search overrides queries explicitly without overwriting teaching selection',()=>{
  const {context,state,run}=workspace({facultyScope:'shared',academicTerm:'Term A',assignedFacultyId:'b',sectionId:3,reviewGlobal:true,reviewSearch:'Student',reviewStatus:'pending',reviewSort:'oldest',reviewPage:1,reviewTeacher:'all',reviewFrom:'',reviewTo:''});
  runClient(readFileSync(new URL('../public/faculty-pages.js',import.meta.url),'utf8'),context);
  const params=new URLSearchParams(run("facultyPagePath('reviews')").split('?')[1]);
  assert.equal(params.get('access'),'all');assert.equal(params.get('sectionId'),'all');assert.equal(params.get('facultyId'),'all');assert.equal(params.get('term'),'all');
  assert.equal(state.sectionId,3);assert.equal(state.assignedFacultyId,'b');assert.equal(state.academicTerm,'Term A');
});
test('existing database RPC receives no new parameter that would require a migration',async()=>{
  let parameters;
  await facultyWorkspace({rpc:async(name,p)=>{parameters=p;return {data:{},error:null}}},'teacher',new URLSearchParams('access=shared&facultyId=all'));
  assert.equal('p_faculty_id' in parameters,false);assert.equal(parameters.p_access,'shared');
});

test('review URLs scope queries independently of the teaching toolbar and never widen a class request',()=>{
  const {context,state,run}=workspace({page:'reviews',sectionId:1,facultyScope:'owned',academicTerm:'Term B'});
  context.location={hash:'#reviews?scope=shared&faculty=b&section=3'};
  for(const file of ['class-flow.js','faculty-pages.js']){
    runClient(readFileSync(new URL(`../public/${file}`,import.meta.url),'utf8'),context);
  }
  const params=()=>new URLSearchParams(run("facultyPagePath('reviews')").split('?')[1]);
  assert.equal(run('classFlowLocation().section.name'),'Section 3');
  assert.equal(params().get('sectionId'),'3');
  assert.equal(params().get('access'),'shared');
  assert.equal(params().get('facultyId'),'b');
  context.location.hash='#reviews?scope=shared&faculty=b&section=6&search=all';
  assert.equal(run('Boolean(classFlowLocation().section)'),false);
  assert.equal(params().get('access'),'shared');
  assert.equal(params().get('sectionId'),'6');
  context.location.hash='#reviews?scope=shared&search=all';
  assert.equal(params().get('access'),'all');
  assert.equal(params().get('sectionId'),'all');
  assert.equal(state.sectionId,1);
  assert.equal(state.academicTerm,'Term B');
});

function runClient(code,context,...options){context.appRoute=context.location||context.appRoute||{hash:''};return vm.runInContext(code,context,...options);}
