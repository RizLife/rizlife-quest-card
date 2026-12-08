import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const [app, student] = await Promise.all([
  readFile(new URL('../public/app.js', import.meta.url), 'utf8'),
  readFile(new URL('../public/student.css', import.meta.url), 'utf8'),
]);

test('quest list uses compact assignment rows instead of oversized task cards', () => {
  assert.match(app, /function studentQuestRow\(q\)/);
  assert.match(app, /class="quest-assignment-row \$\{status\}"/);
  assert.doesNotMatch(app, /function studentTaskCard\(q\)/);
  assert.match(student, /\.quest-assignment-list\{/);
});

test('quest controls use real state for filters, search, counts, and sorting', () => {
  assert.match(app, /questSearch:''/);
  assert.match(app, /questSort:'number'/);
  assert.match(app, /function questFilters\(quests\)/);
  assert.match(app, /function searchQuests\(input,event\)/);
  assert.match(app, /function sortQuests\(value\)/);
  assert.match(app, /shown\.length} of \$\{quests\.length}/);
});

test('quest detail is a dedicated page and preserves existing submission workflow', () => {
  assert.match(app, /function studentQuestDetail\(id\)/);
  assert.match(app, /class="quest-detail-page" tabindex="-1"/);
  assert.match(app, /function questSubmissionForm\(q\)/);
  assert.match(app, /onsubmit="submitQuest\(event,\$\{q\.id\}\)"/);
  assert.doesNotMatch(app, /openModal\(`\$\{dialogHeader\('Task details'/);
});

test('quest details expose complete instructions, evidence, and teacher feedback', () => {
  assert.match(app, /questInstructions\(q\.description\)/);
  assert.match(app, /<h2>Evidence Requirements<\/h2>/);
  assert.match(app, /evidenceDisplay\(s\)/);
  assert.match(app, /Teacher feedback/);
  assert.match(app, /s\.reviewed_at/);
});

test('quest workspace adapts to tablet and mobile widths', () => {
  assert.match(student, /@media\(max-width:900px\)\{\.quest-detail-layout\{grid-template-columns:1fr\}/);
  assert.match(student, /@media\(max-width:620px\)\{\.quest-search-row/);
});

test('student dashboard previews four published quests and distinguishes course progress', () => {
  assert.match(app, /preview=published\.slice\(0,4\)/);
  assert.match(app, /preview\.map\(studentQuestRow\)/);
  assert.match(app, /href="#quests">View Quest Card<\/a>/);
  assert.match(app, /const courseTotal=24/);
  assert.match(app, /max="\$\{courseTotal\}" value="\$\{verified\}" aria-label="Course completion"/);
  assert.match(app, /max="\$\{published\.length\}" value="\$\{verified\}" aria-label="Published quest completion"/);
  assert.match(app, /\['verified','Completed'\]/);
  assert.match(app, /verified:'Completed'/);
});
