import assert from 'node:assert/strict';
import test from 'node:test';
import {runAssistant} from '../src/server/assistant.mjs';
import {matchStudentNames,studentIdentifier} from '../src/server/assistant-students.mjs';

const own={id:1,name:'IT242',teacher_id:'teacher',owned:true};
const shared={id:2,name:'IT243',teacher_id:'colleague',owned:false};
const targetId='10101010-1010-4010-8010-101010101010';
const ownId='20202020-2020-4020-8020-202020202020';
const outsiderId='30303030-3030-4030-8030-303030303030';

function setup(extra=[]){
  const received=[],reads=[],accounts=[];
  let allowed=[own,shared];
  const data={
    section_students:[{section_id:2,student_id:targetId},{section_id:1,student_id:ownId},{section_id:3,student_id:outsiderId},
      ...extra.map(row=>({section_id:2,student_id:row.id}))],
    profiles:[
      {id:targetId,name:'Cristian Miguel Saldua',student_number:'2025-12345',role:'student',active:true},
      {id:ownId,name:'Ángela de la Cruz',student_number:'APC-0042',role:'student',active:true},
      {id:outsiderId,name:'Excluded Student',student_number:'APC-9999',role:'student',active:true},
      ...extra,
    ],
    quests:Array.from({length:10},(_,index)=>({id:index+1,section_id:2,quest_slot:index+1,title:`Reflection ${index+1}`,active:index!==9})),
    submissions:[
      {id:1,student_id:targetId,quest_id:2,status:'rejected'},
      {id:2,student_id:targetId,quest_id:2,status:'submitted'},
      {id:3,student_id:targetId,quest_id:1,status:'verified'},
      {id:4,student_id:ownId,quest_id:3,status:'verified'},
    ],
  };
  const email='angela@student.apc.edu.ph';
  const admin={
    from(table){
      const filters=[];
      const query={
        select(){reads.push(table);return query;},
        eq(key,value){filters.push(row=>row[key]===value);return query;},
        in(key,values){filters.push(row=>values.includes(row[key]));return query;},
        order(){return query;},
        async range(start,end){return {data:data[table].filter(row=>filters.every(fn=>fn(row))).slice(start,end+1)};},
      };
      return query;
    },
    async rpc(name,parameters){
      assert.equal(name,'faculty_workspace');
      assert.equal(parameters.p_actor,'teacher');
      assert.equal(parameters.p_access,'owned');
      return {data:{total:2,items:[
        {id:ownId,email,section_id:1,owned:true,invitationPending:false},
        {id:targetId,email:'hidden@student.apc.edu.ph',section_id:2,owned:false,invitationPending:false},
      ]}};
    },
    auth:{admin:{async getUserById(id){accounts.push(id);return {data:{user:{id,email,email_confirmed_at:'2025-01-01'}}};}}},
  };
  const ask=(question,plan,body={})=>runAssistant({
    teacher:{id:'teacher',role:'teacher',active:true},
    body:{question,...body},admin,contextKey:'student-fixture-key',
    access:{sections:async()=>allowed},
    classify:async({question})=>({route:'work',language:'en',requests:[{kind:'records',text:question}]}),
    complete:async request=>{
      received.push(request.messages.at(-1).content);
      return {text:'Model text',calls:plan?[{type:'function',function:{name:'lookup_rizlife',arguments:JSON.stringify({action:'student',...plan})}}]:[]};
    },
  });
  return {ask,received,reads,accounts,setAllowed:sections=>{allowed=sections;}};
}

test('reproduces the screenshot wording across shared enrollment and an unrelated open class',async()=>{
  const {ask,accounts}=setup();
  const result=await ask('Can you give me the details for the student named Cristian Saldua?',null,{page:{sectionId:1,scope:'owned'}});
  const [card]=result.cards;
  assert.equal(card.kind,'student_profile');
  assert.equal(card.student.name,'Cristian Miguel Saldua');
  assert.equal(card.student.number,'2025-12345');
  assert.equal(card.student.email,null);
  assert.deepEqual(card.sections.map(section=>section.id),[2]);
  assert.deepEqual(card.stats,{missing:7,pending:1,completed:1,returned:0});
  assert.deepEqual(accounts,[]);
});

test('case, accents, middle names and partial names resolve conservatively',()=>{
  const records=[{name:'Cristian Miguel Saldua'},{name:'Ángela de la Cruz'},{name:'Anna Jean Cruz'}];
  for(const text of ['CRISTIAN   SALDUA','Saldua','Cris Sal']){
    assert.deepEqual(matchStudentNames(text,records),{matches:[records[0]],suggestions:false});
  }
  assert.deepEqual(matchStudentNames('angela cruz',records).matches,[records[1]]);
  assert.deepEqual(matchStudentNames('Cruz',records).matches,[records[1],records[2]]);
  assert.deepEqual(matchStudentNames('Cristain Saldua',records),{matches:[records[0]],suggestions:true});
  assert.deepEqual(matchStudentNames('Bert Saldua',records).matches,[]);
});

test('student numbers and verified owned school emails resolve without sending identifiers to the model',async()=>{
  const {ask,received,accounts}=setup();
  const byNumber=await ask('Find student ID APC-0042',{});
  const byEmail=await ask('Find angela@student.apc.edu.ph',{});
  assert.equal(byNumber.cards[0].student.id,ownId);
  assert.equal(byEmail.cards[0].student.email,'angela@student.apc.edu.ph');
  assert.doesNotMatch(received.join(' '),/APC-0042|angela@/);
  assert.deepEqual(accounts,[ownId,ownId]);
  const hidden=await ask('Find hidden@student.apc.edu.ph',{});
  assert.deepEqual(hidden.cards,[]);
  assert.deepEqual(studentIdentifier('Submitted Task 2 on 2026-12-03'),null);
});

test('not found and explicit class restrictions do not fetch activity or leak inaccessible records',async()=>{
  const {ask,reads}=setup();
  const missing=await ask('Find Excluded Student',{studentName:'Excluded Student'});
  assert.match(missing.answer,/couldn’t find that student/);
  const wrongClass=await ask('Find Cristian Saldua in IT242',{studentName:'Cristian Saldua'});
  assert.deepEqual(wrongClass.cards,[]);
  const truncated=await ask('Give me the details of Alex Saldua',{studentName:'Saldua'});
  assert.deepEqual(truncated.cards,[]);
  assert.ok(!reads.includes('submissions'));
});

test('spelling suggestions and duplicate names require confirmation, including paged search results',async()=>{
  const extra=Array.from({length:12},(_,i)=>({id:`duplicate-${i}`,name:`Cris Person ${i}`,role:'student',active:true}));
  const {ask,reads}=setup(extra);
  const fuzzy=await ask('Find Cristain Saldua',{studentName:'Cristain Saldua'});
  assert.match(fuzzy.answer,/confirm a possible spelling match/);
  assert.equal(fuzzy.cards[0].kind,'choices');
  assert.ok(!reads.includes('submissions'));
  const resolved=await ask('Cristian Miguel Saldua',null,{choice:1,context:fuzzy.context});
  assert.equal(resolved.cards[0].student.id,targetId);
  const multiple=await ask('Find Cris',{studentName:'Cris'});
  assert.match(multiple.answer,/Showing 1–5 of 12/);
  const next=await ask('Show more matches',null,{choice:0,context:multiple.context});
  assert.match(next.answer,/Showing 6–10 of 12/);
  await assert.rejects(ask('Student',null,{choice:99,context:next.context}),{status:400});
});

test('follow-ups keep the student ID, page missing work, and recheck access',async()=>{
  const {ask,setAllowed}=setup();
  const first=await ask('Find Cristian Saldua',{studentName:'Cristian Saldua'});
  const task=await ask('Has he submitted Task 2?',{previousStudent:true,studentView:'task',activityName:'Task 2'},{context:first.context});
  assert.match(task.answer,/Task 2.*Pending review/);
  const id=await ask('Ano ang student ID niya?',{previousStudent:true,studentView:'number'},{context:task.context});
  assert.match(id.answer,/2025-12345/);
  const missing=await ask('Which activities is he missing?',{previousStudent:true,studentView:'missing'},{context:id.context});
  assert.equal(missing.cards[0].rows.length,5);
  const button=await ask('Show missing activities',null,{context:id.context,studentFollowUp:'missing'});
  assert.deepEqual(button.cards[0].rows,missing.cards[0].rows);
  const page=await ask('',null,{resultPage:missing.cards[0].nextPage});
  assert.equal(page.rows.length,2);
  setAllowed([own]);
  await assert.rejects(ask('',null,{resultPage:missing.cards[0].nextPage}),{status:403});
  const revoked=await ask('What is his student ID?',{previousStudent:true,studentView:'number'},{context:missing.context});
  assert.doesNotMatch(revoked.answer,/2025-12345/);
  assert.deepEqual(revoked.cards,[]);
});
