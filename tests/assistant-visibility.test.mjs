import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const app = await readFile(new URL('../public/app.js', import.meta.url), 'utf8');

test('Ask Rizal is gated to faculty at the UI boundary', () => {
  assert.match(app, /\$\{administration\?'':assistantWidget\(student\)\}/);
  assert.match(app, /state\.user\?\.role!=='teacher'/);
  assert.match(app, /api\('\/assistant'/);
  assert.match(app, /assistant-suggestions/);
  assert.match(app, /onclick="sendAssistantText\(this\.dataset\.question\)"/);
  assert.match(app, /title="Send message" disabled>\$\{icons\.send\}/);
});
