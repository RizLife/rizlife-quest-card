import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import vm from 'node:vm';

const source = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
const extract = (start, end) => source.slice(source.indexOf(start), source.indexOf(end, source.indexOf(start)));

function questMutation({status='empty', existing=false}={}) {
  const quest = { id:42, quest_slot:7, title:'New quest', description:'Instructions', requirement:'A response' };
  const state = { user:{ role:'teacher' }, sectionId:7, page:'tasks', tasks:{ quests:[] }, teacher:{} };
  if(existing) state.tasks.quests.push({...quest, title:'Original title', active:status==='published', draft:status==='draft'});
  const result = { calls:[], rendered:[], toasts:[] };
  const error = {hidden:true, focus(){this.focused=true}};
  const operation = {textContent:''};
  const attrs = new Map();
  const button = {disabled:false,textContent:'Save'};
  const form = {
    dataset:{section:'7', status},
    getAttribute:name=>attrs.get(name),
    setAttribute:(name,value)=>attrs.set(name,value),
    removeAttribute:name=>attrs.delete(name),
    querySelector:()=>error,
    querySelectorAll:()=>[button]
  };
  const context = vm.createContext({
    state, form, button, document:{ getElementById: id => id==='quest-editor-operation'?operation:null, querySelector:()=>null },
    questEditorFields:()=>({questSlot:7,title:quest.title,description:quest.description,requirement:quest.requirement}),
    questEditorIsDirty:()=>false,
    api:async (path, options) => {
      if (!options) return {students:[]};
      const payload=JSON.parse(options.body);
      result.calls.push({path, method:options.method, payload});
      if(result.failure) throw Error(result.failure);
      return {quest:{...quest, draft:payload.draft ?? false, active:payload.active ?? (typeof payload.draft==='boolean' && !payload.draft)}};
    },
    closeModal:()=>{result.closed=true}, showToast:message=>result.toasts.push(message), console,
    teacherTasks:()=>{result.rendered=[...state.tasks.quests]}
  });
  vm.runInContext(extract('function applySavedTask', 'function teacherReviews'), context);
  return {result, error, button, save(action){
    button.value=action;
    return vm.runInContext(`saveTask({preventDefault(){},currentTarget:form,submitter:button},${existing?42:null})`,context);
  }};
}

test('a new draft appears immediately and a second submission is ignored while saving', async () => {
  const {result, save, button} = questMutation();
  const pending = save('draft');
  assert.equal(button.disabled, true);
  await save('draft');
  await pending;
  assert.equal(result.calls.length, 1);
  assert.equal(result.calls[0].payload.draft, true);
  assert.equal(result.rendered[0].active, false);
  assert.equal(result.rendered[0].title, 'New quest');
  assert.deepEqual(result.toasts, ['Draft saved.']);
});

test('editing preserves publication state and explicit actions publish or unpublish', async () => {
  for (const [status, action, expectedDraft, expectedMethod] of [
    ['draft','save',true,'PUT'], ['draft','publish',false,'PUT'], ['published','save',false,'PUT'],
    ['archived','save',undefined,'PUT'], ['archived','publish',false,'PUT'], ['published','archive',undefined,'PATCH']
  ]) {
    const {result, save} = questMutation({status,existing:true});
    await save(action);
    const [call] = result.calls;
    assert.equal(call.payload.draft, expectedDraft, `${status}, ${action}`);
    assert.equal(call.method, expectedMethod);
    if(action==='archive') assert.deepEqual(call.payload,{active:false,sectionId:7});
  }
});

test('duplicate slot errors leave the quest editor open and allow retry', async () => {
  const {result, error, button, save} = questMutation();
  result.failure = 'That Quest Card slot is already assigned in this class.';
  await save('publish');
  assert.equal(result.closed, undefined);
  assert.equal(error.textContent, result.failure);
  assert.equal(error.hidden, false);
  assert.equal(error.focused, true);
  assert.equal(button.disabled, false);
  assert.deepEqual(result.toasts, []);
});

test('a student submission changes the visible quest status as soon as it is saved', async () => {
  const submission = { id:9, quest_id:42, status:'submitted', evidence_type:'text', evidence:'My work' };
  const state = { student:{ quests:[{ id:42, title:'Quest', submission:null }] } };
  let renderedStatus = null;
  const context = vm.createContext({
    state,
    document:{ querySelector:selector => selector.includes('evidence-type') ? { value:'text' } : { value:'My work' } },
    api:async () => ({ submission }),
    closeModal:() => {}, showToast:() => {},
    route:() => { renderedStatus=state.student.quests[0].submission?.status; }
  });
  vm.runInContext(extract('async function submitQuest', 'function renderTeacher'), context);
  await vm.runInContext('submitQuest({preventDefault(){},submitter:{disabled:false,textContent:"",closest:()=>null}},42)', context);
  assert.equal(renderedStatus, 'submitted');
});
