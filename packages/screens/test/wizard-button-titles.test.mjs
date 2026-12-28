// The two buttons of the wizard's jawata part carry a title (mouseover) of one plain sentence each.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const model = await import('../dist/wizard-model.js');
const source = readFileSync(new URL('../src/Wizard.tsx', import.meta.url), 'utf8');

const INSTALL = 'Downloads the jawata engine, or updates it when it is already installed.';
const UPDATE = 'Opens the jawata-ide download page in your web browser.';

/** The whole text of each <button ...>...</button> element of the source, in order. */
const buttonElements = (text) => text.match(/<button[\s\S]*?<\/button>/g) ?? [];

test('INSTALL_JAWATA_TITLE is the sentence of the Install or update jawata button', () => {
  assert.equal(model.INSTALL_JAWATA_TITLE, INSTALL);
});

test('UPDATE_IDE_TITLE is the sentence of the Update the IDE button', () => {
  assert.equal(model.UPDATE_IDE_TITLE, UPDATE);
});

test('each title is non-empty, ends with a full stop and holds exactly one sentence', () => {
  for (const title of [model.INSTALL_JAWATA_TITLE, model.UPDATE_IDE_TITLE]) {
    assert.equal(typeof title, 'string');
    assert.ok(title.length > 0, 'the title is empty');
    assert.ok(title.endsWith('.'), `the title does not end with a full stop: ${title}`);
    assert.ok(!title.includes('. '), `the title holds more than one sentence: ${title}`);
  }
});

test('each of the two buttons of the jawata part carries its own title in the source', () => {
  const install = buttonElements(source).find(element => element.includes('Install or update jawata'));
  const update = buttonElements(source).find(element => element.includes('Update the IDE'));
  assert.ok(install, 'no button element reads Install or update jawata');
  assert.ok(update, 'no button element reads Update the IDE');
  assert.ok(install.includes('title={INSTALL_JAWATA_TITLE}'), `the Install or update jawata button has no title={'{INSTALL_JAWATA_TITLE}'}: ${install}`);
  assert.ok(update.includes('title={UPDATE_IDE_TITLE}'), `the Update the IDE button has no title={'{UPDATE_IDE_TITLE}'}: ${update}`);
});
