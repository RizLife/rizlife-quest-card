import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {allRows,latestAttempts,rowsByIds} from '../src/server/data.mjs';
import {facultyAccess} from '../src/server/faculty.mjs';

const app=readFileSync(new URL('../public/app.js',import.meta.url),'utf8');
const helpers=readFileSync(new URL('../public/faculty-workspace.js',import.meta.url),'utf8');

test('paged data reads all 14,400 assignments and propagates failures',async()=>{
  const rows=Array.from({length:14400},(_,id)=>({id}));
  const result=await allRows(()=>({range:async(from,to)=>({data:rows.slice(from,to+1),error:null})}));
  assert.equal(result.length,14400);
  assert.equal(result.at(-1).id,14399);
  await assert.rejects(allRows(()=>({range:async()=>({error:Error('database unavailable')})})),/unavailable/);
});

test('large id filters use bounded batches',async()=>{
  const batches=[];
  const ids=Array.from({length:600},(_,i)=>i);
  const result=await rowsByIds(batch=>{batches.push(batch.length);return {range:async()=>({data:batch,error:null})}},ids);
  assert.equal(result.length,600);
  assert.deepEqual(batches,[100,100,100,100,100,100]);
});

test('latest attempts preserve returned history without double-counting progress',()=>{
  const rows=[{id:1,student_id:'a',quest_id:1,status:'rejected'},{id:2,student_id:'a',quest_id:1,status:'submitted'},{id:3,student_id:'b',quest_id:1,status:'verified'}];
  assert.deepEqual(latestAttempts(rows).map(row=>row.id),[2,3]);
});

test('10 faculty, 20 sections, 600 students, 480 quests yield accurate dashboard totals',()=>{
  const students=Array.from({length:600},(_,i)=>({id:`student-${i}`,section_id:Math.floor(i/30)+1,taskCount:24,verified:i%3===0?24:i%3===1?12:0}));
  const context=vm.createContext({students});
  vm.runInContext(app.slice(app.indexOf('function teacherOverviewStats('),app.indexOf('function teacherOverview(){')),context);
  const stats=vm.runInContext('teacherOverviewStats({students,queue:Array(4800),reviews:[]})',context);
  assert.equal(stats.total,600);
  assert.equal(stats.completed,200);
  assert.equal(stats.possible,14400);
  assert.equal(stats.verified,7200);
  assert.equal(stats.percent,50);
});

test('faculty access uses explicit grants and rejects inaccessible sections',async()=>{
  const tables={sections:[{id:1,teacher_id:'a',active:true,name:'Owned'},{id:2,teacher_id:'b',active:true,name:'Shared'},{id:3,teacher_id:'c',active:true,name:'Private'}],section_reviewers:[{teacher_id:'a',section_id:2}],profiles:[{id:'a',name:'Owner'},{id:'b',name:'Partner'}]};
  const admin={from(table){let rows=tables[table];const query={select(){return query},eq(k,v){rows=rows.filter(r=>r[k]===v);return query},in(k,values){rows=rows.filter(r=>values.includes(r[k]));return query},order(){return query},async range(from,to){return {data:rows.slice(from,to+1),error:null}}};return query}};
  const access=facultyAccess(admin);
  const sections=await access.sections('a');
  assert.deepEqual(sections.map(s=>[s.id,s.owned]),[[1,true],[2,false]]);
  assert.equal((await access.requireSection('a',2)).teacher_name,'Partner');
  await assert.rejects(access.requireSection('a',3),error=>error.status===403);
});

test('review filters combine title, section, quest number, faculty and Manila date boundaries',()=>{
  const rows=[{id:1,quest_slot:7,section_id:1,section_name:'AB231',teacher_id:'a',student_name:'Ana',title:'Noli reflection',status:'submitted',submitted_at:'2026-11-30T16:00:00Z'},{id:2,quest_slot:8,section_id:2,teacher_id:'b',student_name:'Bea',title:'Noli reflection',status:'submitted',submitted_at:'2026-11-30T15:59:59Z'}];
  const context=vm.createContext({rows});
  vm.runInContext(app.slice(app.indexOf('function teacherReviewItems('),app.indexOf('function teacherReviews(){')),context);
  for(const search of ['AB231','quest 7','07','Noli']){
    context.search=search;
    const result=vm.runInContext("teacherReviewItems(rows,'pending',search,'oldest','all','a','2026-12-01','2026-12-01')",context);
    assert.deepEqual(Array.from(result,r=>r.id),[1]);
  }
});

test('a successful unfiltered roster response corrects a stale card enrollment count',async()=>{
  const state={sections:[{id:1,studentCount:1},{id:2,studentCount:4}]};
  let readFails=false;
  const context=vm.createContext({state,URLSearchParams,api:async path=>{
    if (!path.startsWith('/teacher/directory')) return {};
    assert.match(path,/sectionId=1&access=owned/);
    if(readFails)throw Error('Directory unavailable');
    return {items:[],total:0,pageSize:25};
  }});
  vm.runInContext(readFileSync(new URL('../public/class-flow.js',import.meta.url),'utf8'),context);
  vm.runInContext('classFlowEntry=(_key,load)=>load({aborted:false})',context);
  const entry=()=>vm.runInContext("classRosterEntry({scope:'owned',section:{id:1,owned:true}})",context);
  await entry();
  assert.equal(state.sections[0].studentCount,0);
  assert.equal(state.sections[1].studentCount,4);
  state.sections[0].studentCount=1;
  readFails=true;
  await assert.rejects(entry(),/Directory unavailable/);
  assert.equal(state.sections[0].studentCount,1);
});

test('class roster ranks pending first and matches student IDs independently of name',()=>{
  const context=vm.createContext({});
  vm.runInContext(readFileSync(new URL('../public/class-flow.js',import.meta.url),'utf8'),context);
  vm.runInContext(`const roster=[
    {id:'a',name:'Ana Santos',student_number:'2026-001',submitted:2,verified:15},
    {id:'b',name:'Noel Cruz',student_number:'2026-002',submitted:2,verified:3},
    {id:'c',name:'Bria Reyes',student_number:'2026-003',submitted:8,verified:0},
    {id:'d',name:'Jana Lim',student_number:'2026-004',submitted:0,verified:24}
  ];`,context);
  const ids=(search,sort,filter)=>Array.from(vm.runInContext(`filteredClassRoster(roster,${JSON.stringify({search,sort,filter})})`,context),item=>item.id);
  assert.deepEqual(ids('','pending','all'),['c','b','a','d']);
  assert.deepEqual(ids('','least','pending'),['c','b','a']);
  assert.deepEqual(ids('2026-004','name','complete'),['d']);
});

test('review revision checks fetch workspace only after an authorized change',async()=>{
  const state={user:{id:'faculty',role:'teacher'},teacher:{reviewRevision:4}};
  let revision=4,refreshes=0;
  const document={hidden:false,querySelector:()=>null};
  const context=vm.createContext({state,document,navigator:{onLine:true},console,setInterval:()=>{},api:async()=>({revision}),refreshLiveData:async()=>{refreshes++;state.teacher.reviewRevision=revision}});
  vm.runInContext(readFileSync(new URL('../public/review-sync.js',import.meta.url),'utf8'),context);
  await vm.runInContext('refreshReviewRevision()',context);
  assert.equal(refreshes,0);
  revision=5;
  await vm.runInContext('refreshReviewRevision()',context);
  assert.equal(refreshes,1);
  await vm.runInContext('refreshReviewRevision()',context);
  assert.equal(refreshes,1);
  document.hidden=true;revision=6;
  await vm.runInContext('refreshReviewRevision()',context);
  assert.equal(refreshes,1);
});

test('roster imports require a selected term when class names are ambiguous',()=>{
  const server=readFileSync(new URL('../src/server/app.mjs',import.meta.url),'utf8');
  const context=vm.createContext({HttpError:Error});
  vm.runInContext(server.slice(server.indexOf('const rosterAliases='),server.indexOf('async function parseRosterFile(')),context);
  context.rows=[{'Student Name':'Ana Santos','Student Email':'ana@student.apc.edu.ph',Section:'AB231'}];
  context.sections=[{id:1,name:'AB231',academic_term:'Term 1'},{id:2,name:'AB231',academic_term:'Term 2'}];
  const ambiguous=vm.runInContext("mapRosterRows(rows,sections,null)",context);
  assert.equal(ambiguous[0].status,'invalid');
  assert.match(ambiguous[0].errors.join(' '),/multiple terms/);
  const selected=vm.runInContext("mapRosterRows(rows,sections,2)",context);
  assert.equal(selected[0].sectionId,2);
  assert.equal(selected[0].status,'valid');
});

test('signing out clears data from both portals before another account signs in',async()=>{
  const state={user:{id:'a'},student:{quests:[]},studentClasses:{classes:[]},teacher:{students:[{name:'Private record'}]},sections:[{id:1}],tasks:{quests:[]},pendingReviewDecision:{id:1},assistantMessages:[{text:'Private question'}]};
  const transitions=[];
  const context=vm.createContext({
    state,invalidateFacultyPages:()=>{state.facultyPages={}},location:{pathname:'/'},closeProfileMenu:()=>{},
    closeModal:({force})=>{assert.equal(force,true);transitions.push('close modal')},
    history:{replaceState:value=>{assert.equal(value,null);transitions.push('replace route')}},
    loginPage:()=>transitions.push('render login')
  });
  vm.runInContext(app.slice(app.indexOf('async function signOut('),app.indexOf('function confirmLogout(')),context);
  await vm.runInContext('signOut(false)',context);
  assert.deepEqual(transitions,['close modal','replace route','render login']);
  for(const key of ['user','student','studentClasses','teacher','tasks','pendingReviewDecision'])assert.equal(state[key],null);
  assert.equal(state.sections.length,0);
  assert.equal(state.assistantMessages.length,0);
});
