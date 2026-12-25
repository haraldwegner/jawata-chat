import { test } from 'node:test';
import assert from 'node:assert/strict';
import { TITLE_ENTRIES } from '../dist/index.js';

const THE_LIST = [
  { id: 'jawataChat.openPlansFolder', title: 'Open the plans folder' },
  { id: 'jawataChat.changePlansFolder', title: 'Change the plans folder…' },
  { id: 'jawataChat.openWorkflowFile', title: 'Open the workflow file' },
];

test('TITLE_ENTRIES holds the three title entries in order, with their ids and titles', () => {
  assert.deepStrictEqual(TITLE_ENTRIES.map((e) => ({ id: e.id, title: e.title })), THE_LIST);
});

test('the ids of TITLE_ENTRIES are unique and each starts with jawataChat.', () => {
  const ids = TITLE_ENTRIES.map((e) => e.id);
  assert.strictEqual(new Set(ids).size, ids.length);
  for (const id of ids) {
    assert.ok(id.startsWith('jawataChat.'), `id ${id} does not start with jawataChat.`);
  }
});

test('every title of TITLE_ENTRIES is non-empty and has no leading or trailing blanks', () => {
  for (const { title } of TITLE_ENTRIES) {
    assert.ok(title.length > 0, 'a title is empty');
    assert.strictEqual(title, title.trim(), `title "${title}" has blanks at an end`);
  }
});
