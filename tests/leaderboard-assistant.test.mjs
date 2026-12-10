import {test} from 'node:test';
import assert from 'node:assert/strict';
import {facultyLeaderboardAnswer} from '../src/server/leaderboard.mjs';

const scopeQuestion='Would you like the leaderboard for a specific section or for all sections?';
const teacher={id:'owner',role:'teacher',active:true};
const options={contextKey:'isolated-test-key'};
function setup(){
  const calls=[];
  const catalog=[{id:1,name:'Section A',owned:true,teacher_name:'Faculty Owner'},
    {id:2,name:'Section B',owned:false,teacher_name:'Faculty Colleague'}];
  const rows=Array.from({length:23},(_,i)=>({rank:i+1,name:`Fixture Student ${i+1}`,points:23-i}));
  const fixture={error:null,reason:null,version:2,rows};
  const admin={rpc:async(name,args)=>{
    calls.push({name,args});
    if(fixture.error)return {error:fixture.error};
    if(args.p_scope==='catalog')return {data:{sections:catalog}};
    const start=(args.p_page-1)*20;
    return {data:{section:{name:args.p_section===2?'Section B':'Section A'},rankingVersion:fixture.version,
      reason:fixture.reason,rows:fixture.rows.slice(start,start+20),total:fixture.rows.length,pageSize:20,page:args.p_page}};
  }};
  const ask=(question,context,extra={})=>facultyLeaderboardAnswer(admin,teacher,{question,context,...extra},options);
  return {calls,ask,admin,fixture,catalog};
}

test('all initial ranking requests ask the exact scope question without fetching data',async()=>{
  const {calls,ask}=setup();
  for(const question of ['leaderboard','Rankings','Hall of Scholars','Who is leading?','Top students','Top 10 students',
    'Show the leaderboard for Section A','Rankings for all sections','How does the leaderboard work?']){
    const result=await ask(question,null,{page:{sectionId:1,rankingScope:'overall'}});
    assert.equal(result.answer,scopeQuestion,question);
    assert.ok(result.context);
  }
  assert.equal(calls.length,0);
});

test('a section choice without a name asks which; a named shared section returns actual rows',async()=>{
  const {calls,ask}=setup();
  const first=await ask('leaderboard');
  const choose=await ask('A specific section',first.context,{choice:0});
  assert.match(choose.answer,/Which section/);
  assert.ok(calls.every(call=>call.args.p_scope==='catalog'));
  const result=await ask('Section B',choose.context);
  assert.match(result.answer,/Section B/);
  assert.match(result.answer,/#1 — Fixture Student 1 — 23 points/);
  assert.match(result.answer,/#20 — Fixture Student 20 — 4 points/);
  assert.equal(calls.at(-1).name,'faculty_scholar_rankings');
  assert.deepEqual(calls.at(-1).args,{p_actor:'owner',p_scope:'shared',p_section:2,p_page:1});
  const rest=await ask('Next page',result.context,{choice:0});
  assert.match(rest.answer,/#23 — Fixture Student 23 — 1 point/);
  assert.doesNotMatch(rest.answer,/#20 —/);
  assert.equal(rest.cards.length,0);
});

test('all sections uses the authorized overall reader regardless of the current page',async()=>{
  const {calls,ask}=setup();
  const first=await ask('rankings',null,{page:{sectionId:1}});
  const result=await ask('all',first.context,{page:{sectionId:1}});
  assert.match(result.answer,/All eligible sections you can access/);
  assert.deepEqual(calls[0],{name:'faculty_scholar_rankings',args:{p_actor:'owner',p_scope:'overall',p_section:null,p_page:1}});
});

test('a section named in the initial request is retained, but a newly named section wins',async()=>{
  const {calls,ask}=setup();
  const first=await ask('Show the leaderboard for Section A');
  await ask('specific',first.context);
  assert.equal(calls.at(-1).args.p_section,1);
  await ask('Section B',first.context);
  assert.equal(calls.at(-1).args.p_section,2);
  const here=await ask('Who is leading the leaderboard in this class?',null,{page:{sectionId:2}});
  await ask('A specific section',here.context,{page:{sectionId:1}});
  assert.equal(calls.at(-1).args.p_section,2,'retain the explicitly referenced initial class');
});

test('unknown or ambiguous sections never silently use the open class',async()=>{
  const {calls,ask,catalog}=setup();
  const first=await ask('rankings');
  const unknown=await ask('Section Z',first.context,{page:{sectionId:1}});
  assert.match(unknown.answer,/could not find.*accessible classes/);
  catalog.push({id:3,name:'Section A',owned:false,teacher_name:'Faculty Colleague'});
  const ambiguous=await ask('Section A',first.context);
  assert.match(ambiguous.answer,/More than one/);
  assert.ok(calls.every(call=>call.args.p_scope==='catalog'));
  await ask('Section A with Faculty Colleague',ambiguous.context);
  assert.equal(calls.at(-1).args.p_section,3);
  const unavailable=await ask('leaderboard for Section Z');
  assert.match((await ask('A specific section',unavailable.context)).answer,/could not find.*accessible classes/);
});

test('an ambiguous scope reply waits, and excluding all sections does not fetch Overall',async()=>{
  const {calls,ask}=setup();
  const first=await ask('leaderboard');
  assert.equal((await ask('yes',first.context)).answer,scopeQuestion);
  assert.equal((await ask('a section or all sections',first.context)).answer,scopeQuestion);
  assert.equal(calls.length,0);
  assert.match((await ask('a specific section, not all sections',first.context)).answer,/Which section/);
  assert.ok(calls.every(call=>call.args.p_scope==='catalog'));
});

test('missing data, access, migrations, and empty rankings give actionable replies',async()=>{
  for(const [changes,expected] of [
    [{error:{code:'42501'}},/ownership.*explicit review access/],
    [{error:{code:'PGRST202'}},/database update.*administrator/],
    [{error:{code:'NETWORK'}},/could not be retrieved.*try again/],
    [{reason:'no-cohort'},/two eligible sections.*same recorded term/],
    [{reason:'hidden'},/owner must enable/],
    [{version:1},/scholar-ranking-completion-migration.sql/],
    [{rows:[]},/no eligible students/],
    [{rows:[{rank:1,name:'Incomplete fixture'}]},/records are incomplete/],
  ]){
    const {ask,fixture}=setup();
    const first=await ask('rankings');
    Object.assign(fixture,changes);
    const result=await ask('All sections',first.context);
    assert.match(result.answer,expected);
    assert.doesNotMatch(result.answer,/#1 —/);
  }
});

test('scope context cannot be tampered with or reused by another actor; cancellation and unrelated requests work',async()=>{
  const {calls,ask,admin}=setup();
  const first=await ask('rankings');
  const tampered=first.context.slice(0,-8)+'AAAAAAAA';
  assert.match((await ask('All sections',tampered)).answer,/expired/);
  const other=await facultyLeaderboardAnswer(admin,{...teacher,id:'other'},{question:'All sections',context:first.context},options);
  assert.match(other.answer,/expired/);
  assert.equal(calls.length,0);
  assert.equal((await ask('cancel',first.context)).context,null);
  assert.equal(await ask('show my pending reviews',first.context),null);
  assert.equal(await ask('rank classes by missing submissions'),null);
  await assert.rejects(facultyLeaderboardAnswer(admin,{...teacher,role:'student'},{question:'leaderboard'},options),{status:403});
});
