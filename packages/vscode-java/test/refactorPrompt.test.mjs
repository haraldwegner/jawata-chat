import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';

const { stagingOf, refactorMiddleware } =createRequire(import.meta.url)('../out/refactorPrompt.js');

const asking = {
  id: 'signature.visibility', uri: 'file:///w/Foo.java', line: 3, column: 4,
  inputs: [{ name: 'visibility', prompt: 'Which visibility?', choices: ['public', 'private'] }, { name: 'factoryMethodName', prompt: 'Name it:', choices: [] }],
};

function asker(answers) {
  const asked = [];
  return {
    asked,
    pick: async (prompt, choices) => { asked.push(['pick', prompt, [...choices]]); return answers.shift(); },
    type: async prompt => { asked.push(['type', prompt]); return answers.shift(); },
  };
}

test('each question is asked in order, a pick when the engine gave choices and free text when it did not, and the answers go back under their names', async () => {
  const host = asker(['private', ' make ']);
  const staged = await stagingOf(asking, host);
  assert.deepEqual(staged, { id: 'signature.visibility', uri: 'file:///w/Foo.java', line: 3, column: 4, inputs: { visibility: 'private', factoryMethodName: 'make' } });
  assert.deepEqual(host.asked, [['pick', 'Which visibility?', ['public', 'private']], ['type', 'Name it:']]);
});

test('cancelling any question stages nothing, and stops asking', async () => {
  const host = asker([undefined, 'never asked']);
  assert.equal(await stagingOf(asking, host), undefined);
  assert.equal(host.asked.length, 1);
});

test('an empty answer is a cancel, because the engine would refuse it', async () => {
  assert.equal(await stagingOf(asking, asker(['public', '   '])), undefined);
});

test('a refactoring that asks nothing is staged at once', async () => {
  const host = asker([]);
  assert.deepEqual(await stagingOf({ id: 'x', uri: 'u', line: 0, column: 0, inputs: [] }, host), { id: 'x', uri: 'u', line: 0, column: 0, inputs: {} });
  assert.equal(host.asked.length, 0);
});

test('a selection end the engine named is staged beside the start and the answers', async () => {
  const selected = { id: 'extract.local', uri: 'file:///w/Foo.java', line: 3, column: 4, endLine: 5, endColumn: 9, inputs: [{ name: 'name', prompt: 'Name it:', choices: [] }] };
  const staged = await stagingOf(selected, asker(['value']));
  assert.deepEqual(staged, { id: 'extract.local', uri: 'file:///w/Foo.java', line: 3, column: 4, endLine: 5, endColumn: 9, inputs: { name: 'value' } });
});

test('a selection end is staged also when the refactoring asks nothing', async () => {
  const selected = { id: 'move.class', uri: 'u', line: 1, column: 2, endLine: 7, endColumn: 8, inputs: [] };
  assert.deepEqual(await stagingOf(selected, asker([])), { id: 'move.class', uri: 'u', line: 1, column: 2, endLine: 7, endColumn: 8, inputs: {} });
});

test('the refactor command is answered by the refactoring run, once, and the library default is not called', async () => {
  const calls = [];
  const run = async asking => { calls.push(['run', asking]); return 'edit'; };
  const next = (command, args) => { calls.push(['next', command, args]); return 'default'; };
  const middleware = refactorMiddleware(run);
  await middleware('jawata.refactor', [{ id: 'x' }], next);
  assert.deepEqual(calls, [['run', { id: 'x' }]]);
});

test('any other command goes to the library default with the same name and arguments, and never to the refactoring', async () => {
  const calls = [];
  const run = async asking => { calls.push(['run', asking]); return 'edit'; };
  const next = (command, args) => { calls.push(['next', command, args]); return 'default'; };
  const middleware = refactorMiddleware(run);
  await middleware('get_at_position', [{ line: 1 }], next);
  assert.deepEqual(calls, [['next', 'get_at_position', [{ line: 1 }]]]);
});

test('the refactor command answers with the refactoring run, and any other command with the library default', async () => {
  const run = async () => 'edit';
  const next = () => 'default';
  const middleware = refactorMiddleware(run);
  assert.equal(await middleware('jawata.refactor', [{ id: 'x' }], next), 'edit');
  assert.equal(await middleware('get_at_position', [], next), 'default');
});
