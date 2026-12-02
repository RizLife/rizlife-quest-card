import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const app = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
const server = readFileSync(new URL('../src/server/app.mjs', import.meta.url), 'utf8');
const schema = readFileSync(new URL('../supabase/schema.sql', import.meta.url), 'utf8');
const migration = readFileSync(new URL('../supabase/quest-card-migration.sql', import.meta.url), 'utf8');
const card = readFileSync(new URL('../public/quest-card.js', import.meta.url), 'utf8');
const css = readFileSync(new URL('../public/class-flow.css', import.meta.url), 'utf8');

test('both Quest Card modes use the same 24 tiles and reserve unassigned slots', () => {
  const context = vm.createContext({icons:{check:'check',clock:'clock'},escapeHtml:String,questPreview:String,classProgress:()=>'<progress></progress>'});
  vm.runInContext(card, context);
  const render=mode=>vm.runInContext(`QuestCard({mode:'${mode}',classroom:{id:1,name:'IT242'},student:{name:'QA Student'},quests:['pending','submitted','rejected','verified'].map((status,index)=>({id:index+1,quest_slot:index+1,title:'Test quest',submission:index?{status}:null}))})`,context);
  for(const html of [render('student'),render('reviewer')]){
    assert.equal((html.match(/class="quest-ball-tile/g)||[]).length,24);
    assert.equal((html.match(/ disabled>/g)||[]).length,20);
    assert.match(html,/class="quest-ball-tile submitted"[^>]*>[\s\S]*?>02</);
    assert.match(html,/<span class="sr-only">Submitted, awaiting review<\/span>/);
    assert.match(html,/<span class="sr-only">Needs revision<\/span>/);
    assert.match(html,/<span class="sr-only">Verified<\/span>/);
    assert.match(html,/1\/24 verified/);
  }
});

test('teacher Quest Card creates from empty slots and edits filled slots', () => {
  assert.match(app, /openTaskForm\(null,\$\{slot\}\)/);
  assert.match(app, /openTaskForm\(\$\{quest\.id\}\)/);
  assert.match(app, /id="task-slot" required/);
  assert.match(app, /questSlot:Number\(document\.querySelector\('#task-slot'\)\.value\)/);
  assert.match(app, /completed_count/);
});

test('quest slots are validated and unique per class in schema and migration', () => {
  for (const sql of [schema, migration]) {
    assert.match(sql, /quest_slot.*between 1 and 24/is);
    assert.match(sql, /quests_section_slot_unique_idx/is);
    assert.match(sql, /section_id,\s*quest_slot/is);
  }
  assert.match(server, /function assertQuestSlot/);
  assert.match(server, /error\?\.code==='23505'/);
  assert.match(server, /requireOwnedSection\(teacher\.id,body\.sectionId\)/);
});

test('Quest Card is responsive and exposes accessible status text', () => {
  assert.match(css, /grid-template-columns:repeat\(6/);
  assert.match(css, /@media \(max-width:820px\).*repeat\(4/s);
  assert.match(css, /@media \(max-width:480px\).*repeat\(3/s);
  assert.match(card, /class="quest-ball-label">\$\{title\}/);
  assert.match(card, /class="sr-only">\$\{questCardStates\[status\]\.label\}/);
  assert.match(card, /Quest Card status legend/);
});

test('student queries return only active quests from enrolled classes with stable slots', () => {
  assert.match(server, /select\('id,title,description,requirement,section_id,quest_slot'\)/);
  assert.match(server, /\.in\('section_id',sectionIds\)\.eq\('active', true\)/);
  assert.match(server, /section_students.*student_id/s);
});
