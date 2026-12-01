import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {reviewResults} from '../src/server/review-groups.mjs';
import {facultyReviews} from '../src/server/student-reviews.mjs';

test('student aggregation includes all matching quests before paging and merges authorized enrollments',()=>{
  const rows=Array.from({length:1200},(_,i)=>({id:i+1,student_id:`s-${Math.floor(i/24)}`,student_name:`Student ${Math.floor(i/24)}`,student_number:`ID-${Math.floor(i/24)}`,section_id:i%2+1,section_name:`Section ${i%2+1}`,teacher_id:`faculty-${i%2}`,teacher_name:'Verified faculty name',status:['submitted','verified','rejected'][i%3],submitted_at:'2026-12-01T01:00:00Z'}));
  const p={p_mode:'review-students',p_status:'pending',p_sort:'oldest',p_page:1,p_page_size:20};
  const first=reviewResults(rows,p),second=reviewResults(rows,{...p,p_page:2});
  assert.equal(first.total,50);assert.equal(first.counts.all,1200);assert.equal(first.counts.pending,400);
  assert.equal(first.studentCounts.pending,50);assert.equal(first.items.length,20);
  assert.ok(first.items.every(s=>s.pending===8&&s.verified===8&&s.returned===8&&s.contexts.length===2));
  assert.ok(second.items.every(s=>!first.items.some(other=>other.id===s.id)));
  assert.equal(reviewResults(rows,{...p,p_mode:'reviews',p_page_size:100}).items.length,100);
});

test('new RPC errors cannot turn permission or service failures into a fallback',async()=>{
  for(const code of ['42501','XX000','PGRST301'])await assert.rejects(facultyReviews({rpc:async()=>({error:{code}}),from:()=>assert.fail('No fallback for authorization/service errors')},'actor',new URLSearchParams(),'students'));
});

test('collapsed workspace preserves hierarchy and default review preferences are student-centered',()=>{
  const app=readFileSync(new URL('../public/app.js',import.meta.url),'utf8');
  assert.match(app,/reviewMode:readPreference\('rizlife-review-mode'\)==='submissions'\?'submissions':'students'/);
  const state={workspaceCollapsed:true,facultyScope:'shared',academicTerm:'Term 1',assignedFacultyId:'b',sectionId:2,sections:[{id:2,name:'Section A',academic_term:'Term 1',owned:false,teacher_id:'b',teacher_name:'Faculty B',studentCount:30}]};
  const c=vm.createContext({state,URLSearchParams,icons:{tasks:'',people:'',check:''},escapeHtml:String,initials:()=>''});
  vm.runInContext(readFileSync(new URL('../public/teaching-workspace.js',import.meta.url),'utf8'),c);
  const html=vm.runInContext('facultyScopeControls()',c);
  assert.match(html,/aria-expanded="false" aria-controls="teaching-workspace-body"/);
  assert.match(html,/id="teaching-workspace-body" hidden/);assert.match(html,/Faculty B · Section A/);
  assert.equal(state.assignedFacultyId,'b');assert.equal(state.sectionId,2);
});
