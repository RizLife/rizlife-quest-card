import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import ExcelJS from 'exceljs';

function workspace() {
  const sandbox={console,URLSearchParams,URL,setTimeout:()=>{},clearTimeout:()=>{},requestAnimationFrame:()=>{},queueMicrotask:()=>{},
    document:{querySelector:()=>({}),addEventListener:()=>{}},window:{addEventListener:()=>{}},
    localStorage:{getItem:()=>null},matchMedia:()=>({matches:false,addEventListener:()=>{}}),MutationObserver:class{observe(){}},location:{hash:'',pathname:'/',search:''}};
  const context=vm.createContext(sandbox);
  for(const file of ['public/teacher-notifications.js','public/faculty-workspace.js','public/app.js']) {
    const source=readFileSync(new URL(`../${file}`,import.meta.url),'utf8').replace(/\nstart\(\);\s*$/,'');
    vm.runInContext(source,context);
  }
  vm.runInContext(`shell=html=>{globalThis.html=html};state.user={id:'teacher-a',role:'teacher',name:'Dr. Test',email:'teacher@apc.edu.ph'};
    state.sections=[{id:1,name:'AB231',teacher_id:'teacher-a',teacher_name:'Dr. Test',owned:true,studentCount:30,taskCount:24,verifiedProgress:10,pendingReviews:1},{id:2,name:'AB232',teacher_id:'teacher-b',teacher_name:'Faculty B',owned:false,studentCount:30,taskCount:0,verifiedProgress:null,pendingReviews:0}];
    state.sectionId='all';state.teacher={section:{id:'all',name:'All Sections'},sections:state.sections,students:[{id:'student-a',name:'Ana',owned:true,section_id:1,section_name:'AB231',taskCount:24,verified:3,submitted:1,rejected:0},{id:'student-b',name:'Bea',owned:false,section_id:2,section_name:'AB232',taskCount:0,verified:0,submitted:0,rejected:0}],reviews:[],queue:[],notifications:[],reviewNotifications:[],activity:[]};`,context);
  return context;
}

test('faculty pages render all-section and shared-class views without owner actions',async()=>{
  const c=workspace();
  for(const call of ['teacherOverview()','teacherSections()','teacherReviews()']){
    vm.runInContext(call,c);
    assert.match(c.html,/All Sections/);
    assert.doesNotMatch(c.html,/undefined|NaN/);
  }
  vm.runInContext("state.sectionId=2;state.teacher.section=state.sections[1];teacherSections()",c);
  assert.doesNotMatch(c.html,/onclick="(?:deleteClass|openStudentForm|openReviewAccess|openJoinCodeManager)/);
  await vm.runInContext('teacherTasks()',c);
  assert.match(c.html,/shared for verification/);
  vm.runInContext('state.sectionId=1;state.teacher.section=state.sections[0];teacherSections()',c);
  assert.match(c.html,/onclick="openReviewAccess\(\)"/);
  assert.match(c.html,/onclick="openStudentForm\(\)"/);
});

test('unassigned Overview never announces completion and draft editor exposes publication choice',()=>{
  const c=workspace();
  vm.runInContext("state.teacher.students=[];teacherOverview()",c);
  assert.match(c.html,/No published quests assigned yet/);
  assert.doesNotMatch(c.html,/100%/);
  vm.runInContext(`
    const dialog={classList:{add(){}},removeAttribute(){},setAttribute(){}};
    const form={dataset:{}};
    document.getElementById=()=>null;
    document.querySelector=()=>null;
    questEditorFields=()=>({questSlot:3});
    openModal=content=>{globalThis.html=content;return {classList:{add(){}}, querySelector:selector=>selector==='form'?form:dialog}};
    state.sectionId=1;state.tasks={quests:[{id:42,quest_slot:1}]};openTaskForm(null,3);
  `,c);
  assert.match(c.html,/<option value="3" selected/);
  assert.match(c.html,/<option value="1"\s+disabled/);
  assert.match(c.html,/value="draft">Save draft/);
  assert.match(c.html,/value="publish">Publish quest/);
  assert.doesNotMatch(c.html,/type="checkbox"/);
});

test('ExcelJS still round-trips rosters after UUID security override',async()=>{
  const workbook=new ExcelJS.Workbook(),sheet=workbook.addWorksheet('Students');
  sheet.addRows([['Student Name','Student Email','Student ID'],['Ana Santos','ana@student.apc.edu.ph','2026-001']]);
  // Conditional formatting also loads the ExcelJS module which consumes UUID v4.
  sheet.addConditionalFormatting({ref:'C2',rules:[{type:'dataBar',minLength:0,maxLength:100,cfvo:[{type:'min'},{type:'max'}],color:{argb:'FF142654'}}]});
  const saved=await workbook.xlsx.writeBuffer(),loaded=new ExcelJS.Workbook();
  await loaded.xlsx.load(saved);
  assert.equal(loaded.worksheets[0].getCell('A2').value,'Ana Santos');
  assert.equal(loaded.worksheets[0].getCell('C2').value,'2026-001');
});
