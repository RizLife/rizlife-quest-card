import test from 'node:test';
import assert from 'node:assert/strict';
import {readAssistantActivity,readAssistantEnrollments} from '../src/server/assistant-records.mjs';
import {parseJsonBody} from '../src/server/http.mjs';

function database(rows,errors={}){
  const reads=[],signals=[];
  return {reads,signals,from(table){
    reads.push(table);
    const filters=[];
    const query={select(){return query;},order(){return query;},
      eq(key,value){filters.push(row=>row[key]===value);return query;},
      in(key,ids){filters.push(row=>ids.includes(row[key]));return query;},
      abortSignal(signal){signals.push(signal);return query;},
      async range(start,end){return errors[table]?{error:errors[table]}:{data:(rows[table]||[]).filter(row=>filters.every(filter=>filter(row))).slice(start,end+1)};}
    };
    return query;
  }};
}
const sections=[{id:1,name:'Section A'},{id:2,name:'Section B'}];

test('real retrieval calculations separate enrollment, student completion, and reviewer attribution',async()=>{
  const admin=database({section_students:[{section_id:1,student_id:'a'},{section_id:1,student_id:'b'},{section_id:1,student_id:'inactive'},{section_id:2,student_id:'a'}],
    profiles:[{id:'a',name:'Ana',active:true,role:'student'},{id:'b',name:'Ben',active:true,role:'student'},{id:'inactive',active:false,role:'student'}],
    quests:[{id:1,section_id:1,active:true},{id:2,section_id:1,active:true},{id:3,section_id:1,active:false},{id:4,section_id:2,active:true}],
    faculty_latest_attempts:[{id:1,quest_id:1,student_id:'a',status:'verified',reviewed_by:'owner'},{id:2,quest_id:2,student_id:'a',status:'submitted'},
      {id:3,quest_id:1,student_id:'b',status:'rejected',reviewed_by:'reviewer'},{id:4,quest_id:3,student_id:'a',status:'verified',reviewed_by:'reviewer'},
      {id:5,quest_id:4,student_id:'a',status:'verified',reviewed_by:'reviewer'},{id:6,quest_id:1,student_id:'inactive',status:'verified',reviewed_by:'owner'}]});
  const [a,b]=await readAssistantActivity(admin,sections,true);
  assert.equal(a.learners.size,2);assert.equal(a.progress,25);assert.equal(a.completed,0);
  assert.equal(a.pending,1);assert.equal(a.approved,2);assert.equal(a.approvedBy.get('owner'),1);assert.equal(a.approvedBy.get('reviewer'),1);
  assert.deepEqual(a.learners.get('b'),{name:'Ben',attempted:1,approved:0,pending:0,returned:1});
  assert.equal(b.progress,100);assert.equal(b.completed,1);
  assert.ok(admin.signals.length>0);assert.equal(new Set(admin.signals).size,1);
  admin.reads.length=0;
  assert.deepEqual((await readAssistantEnrollments(admin,sections)).map(row=>row.students),[2,1]);
  assert.deepEqual(admin.reads,['section_students','profiles']);
});

test('empty enrollment never reads submissions and legitimate empty classes retain null progress',async()=>{
  const admin=database({quests:[{id:1,section_id:1,active:true}]});
  const [group]=await readAssistantActivity(admin,[sections[0]],true);
  assert.equal(group.learners.size,0);assert.equal(group.progress,null);assert.equal(group.pending,0);
  assert.ok(!admin.reads.includes('faculty_latest_attempts'));assert.ok(!admin.reads.includes('submissions'));
});

test('database faults propagate instead of becoming empty results or legacy fallback',async()=>{
  const fault={code:'42501',message:'Permission denied'};
  const admin=database({section_students:[{section_id:1,student_id:'a'}],quests:[{id:1,section_id:1,active:true}]},{faculty_latest_attempts:fault});
  await assert.rejects(readAssistantActivity(admin,[sections[0]]),error=>error===fault);
  assert.ok(!admin.reads.includes('submissions'));
});

test('assistant JSON limit rejects oversized input while the existing upload limit remains compatible',async()=>{
  const request=async function*(){yield Buffer.from(JSON.stringify({question:'x'.repeat(5000)}));};
  await assert.rejects(parseJsonBody(request(),4096),{status:413});
  assert.equal((await parseJsonBody(request())).question.length,5000);
});
