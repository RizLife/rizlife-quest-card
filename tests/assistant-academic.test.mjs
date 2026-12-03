import assert from 'node:assert/strict';
import test from 'node:test';
import {runAssistant} from '../src/server/assistant.mjs';
import {readAcademicQuery} from '../src/server/assistant-academic.mjs';

const classes=[
  {id:1,name:'IT242',teacher_id:'faculty',owned:true},
  {id:2,name:'IT243',teacher_id:'colleague',owned:false},
];
const quests=classes.flatMap(section=>[1,2,3].map(slot=>({
  id:section.id*10+slot,section_id:section.id,quest_slot:slot,title:`Reflection ${slot}`,active:true,
})));
const missing=(activity='Task 2',output='list')=>({output,filters:[{activity,status:'missing'}]});
const plan=(academic,classNames)=>({action:'student_query',academic,classNames});

function fixture(size=20,submissions=[],published=quests){
  const students=Array.from({length:size},(_,index)=>({id:String(index+1).padStart(5,'0'),name:`Learner ${index+1}`,role:'student',active:true}));
  const tables={
    section_students:[...students.map(student=>({section_id:1,student_id:student.id})),{section_id:2,student_id:students[0]?.id},{section_id:1,student_id:'withdrawn'}],
    profiles:[...students,{id:'withdrawn',name:'Withdrawn student',role:'student',active:false}],
    submissions,quests:published,
  };
  const reads=[];
  const admin={from(table){
    const conditions=[];
    const query={
      select(columns){reads.push({table,columns});return query;},
      eq(key,value){conditions.push(row=>row[key]===value);return query;},
      in(key,values){conditions.push(row=>values.includes(row[key]));return query;},
      order(){return query;},
      async range(start,end){return tables[table]?{data:tables[table].filter(row=>conditions.every(fn=>fn(row))).slice(start,end+1)}:{error:{code:'42P01'}};},
    };
    return query;
  }};
  const ask=(question,tool,body={},overrides={})=>runAssistant({
    teacher:{id:'faculty',role:'teacher',active:true},body:{question,...body},
    contextKey:'fixture-signing-key',admin,access:{sections:async()=>classes},
    classify:async({question})=>({route:'work',language:'en',requests:[{kind:tool?.action==='correct'?'followup':'records',text:question}]}),
    readQuests:async selected=>published.filter(quest=>selected.some(section=>section.id===quest.section_id)),
    complete:async()=>{assert.ok(tool,'Unexpected model call');return {calls:[{type:'function',function:{name:'lookup_rizlife',arguments:JSON.stringify(tool)}}]};},
    ...overrides,
  });
  return {ask,reads,admin};
}

for (const size of [0,1,5,6,20,50,250]) test(`academic lists are bounded and complete for ${size} eligible students`,async()=>{
  const {ask}=fixture(size);
  const result=await ask('Which student has not been done to Task 2 in IT242?',plan(missing(),['IT242']));
  if(!size){
    assert.match(result.answer,/no active enrolled/i);
    assert.deepEqual(result.cards,[]);
    return;
  }
  const [card]=result.cards;
  assert.equal(card.kind,'academic_students');
  assert.equal(card.total,size);
  assert.equal(card.submitted,0);
  assert.equal(card.rows.length,Math.min(5,size));
  let names=card.rows.map(row=>row.name);
  let next=card.nextPage;
  while(next){
    const page=await ask('',null,{resultPage:next});
    assert.ok(page.rows.length<=20);
    names.push(...page.rows.map(row=>row.name));
    next=page.nextPage;
  }
  assert.equal(names.length,size);
  assert.equal(new Set(names).size,size);
  assert.ok(!names.includes('Withdrawn student'));
});

test('class choice continues a count, names follow-up keeps filters, and task and class switches are fresh',async()=>{
  const {ask,reads}=fixture(20);
  const pending=await ask('Ilan ang hindi pa nagpasa ng Task 2?',plan(missing('Task 2','count')));
  assert.deepEqual(pending.cards[0].options.map(row=>row.id),[1,2]);
  assert.equal(reads.length,0);
  await assert.rejects(ask('IT242',null,{context:pending.context,choice:999}),{status:400});
  const chosen=await ask('IT242',null,{context:pending.context,choice:1});
  const typed=await ask('IT242.',null,{context:pending.context});
  assert.equal(chosen.answer,typed.answer);
  assert.match(chosen.answer,/20 of 20/);
  assert.deepEqual(chosen.cards,[]);
  assert.ok(!reads.some(read=>read.columns==='id,name'));
  const roster=await ask('Who are they?',plan({reuse:true,output:'list'}),{context:chosen.context});
  assert.equal(roster.cards[0].rows.length,5);
  const task=await ask('How about Task 3?',null,{context:roster.context});
  assert.match(task.cards[0].title,/Task 3/);
  const correction=await ask('Wait ibang section pala',{action:'correct'},{context:task.context});
  assert.equal(correction.cards[0].entity,'class');
  const recovered=await ask('IT243',null,{context:correction.context,choice:2});
  assert.match(recovered.cards[0].title,/Task 3/);
  const switched=await ask('What about IT243?',null,{context:task.context});
  assert.equal(switched.cards[0].section.id,2);
  assert.equal(switched.cards[0].total,1);
  const absent=await ask('How about IT241?',null,{context:switched.context});
  assert.match(absent.answer,/find IT241/);
  assert.deepEqual(absent.cards,[]);
  await assert.rejects(ask('',null,{resultPage:roster.cards[0].nextPage},{access:{sections:async()=>[classes[1]]}}),{status:403});
  await assert.rejects(ask('',null,{resultPage:roster.cards[0].nextPage},{teacher:{id:'other',role:'teacher',active:true}}),{status:400});
});

test('latest attempts distinguish missing, pending, returned and verified and support AND filters',async()=>{
  const attempt=(id,student_id,quest_id,status)=>({id,student_id,quest_id,status});
  const {ask,admin}=fixture(5,[
    attempt(1,'00001',12,'rejected'),attempt(2,'00001',12,'verified'),
    attempt(3,'00002',12,'submitted'),attempt(4,'00003',12,'rejected'),
    attempt(5,'00004',11,'verified'),attempt(6,'withdrawn',12,'verified'),
  ]);
  const result=await readAcademicQuery(admin,classes[0],[quests[1]],{filters:[{questId:12,status:'missing'}]});
  assert.equal(result.total,2);
  assert.deepEqual(result.breakdown[0],{id:12,slot:2,title:'Reflection 2',missing:2,pending:1,completed:1,returned:1,submitted:3});
  const both=await ask('Who completed Task 1 but has not submitted Task 2 in IT242?',plan({
    output:'list',filters:[{activity:'Task 1',status:'completed'},{activity:'Task 2',status:'missing'}],
  },['IT242']));
  assert.deepEqual(both.cards[0].rows.map(row=>row.name),['Learner 4']);
  const percent=await ask('What percentage completed Task 2 in IT242?',plan({output:'percentage',filters:[{activity:'Task 2',status:'completed'}]},['IT242']));
  assert.match(percent.answer,/20%/);
  const comparison=await ask('Compare Task 1 and Task 2 in IT242',plan({output:'compare',filters:[{activity:'Task 1',status:'completed'},{activity:'Task 2',status:'completed'}]},['IT242']));
  assert.deepEqual(comparison.cards[0].rows.map(row=>row.count),[1,1]);
  const threshold=await ask('Which students have three or more missing activities in IT242?',plan({minimumMissing:3},['IT242']));
  assert.deepEqual(threshold.cards[0].rows.map(row=>row.name),['Learner 5']);
});

test('ambiguous titles request verified activity choices and drafts cannot replace missing published tasks',async()=>{
  const duplicate={...quests[0],id:18,quest_slot:8,title:quests[1].title};
  const draft={...quests[0],id:19,quest_slot:9,active:false};
  const {ask}=fixture(6,[],[...quests,duplicate,draft]);
  const pending=await ask('Who has not submitted activity “Reflection 2” in IT242?',plan(missing('Reflection 2'),['IT242']));
  assert.deepEqual(pending.cards[0].options.map(option=>option.id),[12,18]);
  const selected=await ask('Task 8',null,{context:pending.context,choice:18});
  assert.match(selected.cards[0].title,/Task 8/);
  const absent=await ask('Who has not submitted Task 9 in IT242?',plan(missing('Task 9'),['IT242']));
  assert.match(absent.answer,/couldn’t find Task 9/);
  assert.deepEqual(absent.cards,[]);
});

test('all verified gives a legitimate empty result and changed results cannot be stitched onto an older preview',async()=>{
  const attempts=[];
  const {ask}=fixture(6,attempts);
  const first=await ask('Who has not submitted Task 2 in IT242?',plan(missing(),['IT242']));
  for(let index=1;index<=6;index++)attempts.push({id:index,student_id:String(index).padStart(5,'0'),quest_id:12,status:'verified'});
  await assert.rejects(ask('',null,{resultPage:first.cards[0].nextPage}),{status:409});
  const latest=await ask('Who has not submitted Task 2 in IT242?',plan(missing(),['IT242']));
  assert.match(latest.answer,/0 of 6/);
  assert.deepEqual(latest.cards,[]);
});

test('dated attempts use Manila calendar days and preserve latest-attempt semantics',async()=>{
  const {ask}=fixture(3,[
    {id:1,student_id:'00001',quest_id:12,status:'rejected',submitted_at:'2026-12-02T15:59:59Z'},
    {id:2,student_id:'00001',quest_id:12,status:'submitted',submitted_at:'2026-12-02T16:00:00Z'},
    {id:3,student_id:'00002',quest_id:12,status:'verified',submitted_at:'2026-12-03T15:59:59Z'},
    {id:4,student_id:'00003',quest_id:12,status:'submitted',submitted_at:'2026-12-03T16:00:00Z'},
  ]);
  const academic={output:'count',filters:[{activity:'Task 2',status:'submitted'}],dateFrom:'2026-12-03',dateThrough:'2026-12-03'};
  const result=await ask('How many submitted Task 2 in IT242 on 2026-12-03?',plan(academic,['IT242']));
  assert.match(result.answer,/2 of 3/);
  assert.match(result.answer,/Manila/);
  const named=await ask('Did student “Learner 2” submit Task 2 in IT242?',{...plan({filters:academic.filters},['IT242']),studentName:'Learner 2'});
  assert.match(named.answer,/Task 2.*Verified/);
});

test('a missing activity prompts for authorized choices without reading submissions',async()=>{
  const {ask,reads}=fixture(6);
  const pending=await ask('Who still needs to submit the activity in IT242?',plan(missing(''),['IT242']));
  assert.equal(pending.cards[0].entity,'activity');
  assert.deepEqual(pending.cards[0].options.map(item=>item.id),[11,12,13]);
  assert.equal(reads.length,0);
  const choice=await ask('Task 2',null,{context:pending.context,choice:12});
  assert.match(choice.cards[0].title,/Task 2/);
  const typed=await ask('Task 3',null,{context:pending.context});
  assert.match(typed.cards[0].title,/Task 3/);
});
