import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import vm from 'node:vm';

const source = readFileSync(new URL('../public/class-members.js', import.meta.url), 'utf8');
const client = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');

function membersWorkspace(total = 120) {
  const classmates = Array.from({ length:total }, (_, index) => ({
    name:`Student ${String(index + 1).padStart(3, '0')}`,
    avatarUrl:null,
    isCurrentUser:index === total - 1
  }));
  const classroom = { id:7, name:'IT242', teacherName:'Teacher', classmateCount:total, classmates };
  const results = { innerHTML:'' };
  const count = { textContent:'' };
  const search = { focus:() => {} };
  const document = { querySelector:selector => ({
    '#class-member-results':results,
    '#class-member-count':count,
    '#class-member-search':search
  })[selector] || null };
  const context = vm.createContext({
    state:{ studentClasses:{ classes:[classroom] } },
    document,
    avatarMarkup:user => `<span>${user.name}</span>`,
    escapeHtml:value => value,
    portalSearch:() => '',
    dialogHeader:() => '',
    openModal:() => {},
    showToast:() => {}
  });
  vm.runInContext(source, context);
  return { context, classroom, results, count };
}

test('class preview stays compact and includes the signed-in student', () => {
  const app = membersWorkspace();
  const preview = vm.runInContext('previewClassmates(state.studentClasses.classes[0])', app.context);
  assert.equal(preview.length, 3);
  assert.equal(preview.at(-1).isCurrentUser, true);
});

test('member dialog pages and searches a large class list', () => {
  const app = membersWorkspace();
  vm.runInContext('openClassMembers(7)', app.context);
  assert.equal((app.results.innerHTML.match(/classmate-card/g) || []).length, 24);
  assert.match(app.results.innerHTML, /Show more members/);
  vm.runInContext('showMoreClassMembers()', app.context);
  assert.equal((app.results.innerHTML.match(/classmate-card/g) || []).length, 48);
  vm.runInContext("searchClassMembers('Student 120')", app.context);
  assert.equal((app.results.innerHTML.match(/classmate-card/g) || []).length, 1);
  assert.equal(app.count.textContent, '1 of 120 students');
});

test('My Class retains invitations for students without a current class and preserves previous classes', () => {
  const { context, classroom } = membersWorkspace(3);
  classroom.myProgress = { verified:1, total:2, percent:50 };
  classroom.questCount = 2;
  context.shell = html => { context.html = html; };
  context.emptyState = (title, detail) => `<h2>${title}</h2><p>${detail}</p>`;
  vm.runInContext(client.slice(client.indexOf('function joinClassForm(){'), client.indexOf('async function redeemJoinCode(')), context);

  vm.runInContext('myClassesPage()', context);
  assert.match(context.html, /my-class-card/);
  assert.match(context.html, /1\/2 verified/);
  assert.match(context.html, /classmate-card/);
  assert.match(context.html, /View all members/);
  assert.doesNotMatch(context.html, /join-code-panel/);

  classroom.lifecycle = 'historical';
  vm.runInContext('myClassesPage()', context);
  assert.match(context.html, /Previous classes/);
  assert.match(context.html, /View all members/);
  assert.match(context.html, /join-code-panel/);

  context.state.studentClasses.classes = [];
  vm.runInContext('myClassesPage()', context);
  assert.match(context.html, /Join your class/);
  assert.match(context.html, /join-code-panel/);
  assert.match(context.html, /onsubmit="redeemJoinCode\(event\)"/);
  assert.match(context.html, /id="student-join-code"/);
  assert.match(context.html, />Request to join<\/button>/);
});
