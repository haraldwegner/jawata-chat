// 28i R1.1 stage 3, step 3.4 (D20b): the "/" button keeps what is typed. It opens the command list without touching the field's text; picking a
// command from it with a sentence in the field puts the command in front of the sentence, and sends nothing until the person presses Enter.
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { act, closeDom, viewOn } from './dom.mjs';

after(closeDom);

// the commands this test defines itself: refactor takes input, memo does not, plan takes input, zzextra does not (its name is the one /zz narrows to)
const COMMANDS = [
  { name: 'refactor', description: 'Refactors the code', input: { hint: 'what to refactor' } },
  { name: 'memo', description: 'Writes a note' },
  { name: 'plan', description: 'Plans the work', input: { hint: 'the goal' } },
  { name: 'zzextra', description: 'added by the test' },
];

const isAvailableCommands = (line) => line.msg?.params?.update?.sessionUpdate === 'available_commands_update';

/** The chat connected, with the commands given (the way render-input.test.mjs line 33 adds them). */
async function ready(v, list = COMMANDS) {
  await v.connect();
  await v.settle();
  await act(async () => {
    v.port.post({ type: 'sessionUpdate', sessionId: v.sessions.getActiveSessionId(), update: { sessionUpdate: 'available_commands_update', availableCommands: list } });
  });
  await v.settle();
}

const field = (v) => v.$('textarea');
const popupOpen = (v) => v.$('.slash-popup').classList.contains('open');
const listed = (v) => v.$$('.slash-popup-item .cmd-name').map(e => e.textContent);
const slashButton = (v) => v.$$('.tool-btn').find(b => b.textContent === '/');
const itemNamed = (v, name) => v.$$('.slash-popup-item').find(e => e.querySelector('.cmd-name').textContent === '/' + name);
const prompts = (v) => v.host.traffic.filter(t => t.direction === 'send' && t.message.method === 'session/prompt');

/** Sends what is in the field with Enter, and checks that it went as one prompt with exactly that text. */
async function enterSendsOnePrompt(v, text) {
  await v.key('Enter');
  await v.settle(() => prompts(v).length > 0);
  assert.equal(prompts(v).length, 1, 'Enter did not send one prompt');
  const sent = prompts(v)[0].message.params.prompt;
  assert.equal(sent.length, 1, 'the prompt has more than one block');
  assert.equal(sent[0].text, text, 'the prompt is not exactly the field\'s text');
}

test('the / button keeps a typed sentence in the field and opens the whole list, unfiltered', async () => {
  const v = await viewOn('R1');
  try {
    await ready(v);
    await v.type('fix the tests');
    await v.click(slashButton(v));
    assert.equal(field(v).value, 'fix the tests', 'the / button changed the text of the field');
    assert.ok(popupOpen(v), 'the list is not open');
    assert.equal(v.$$('.slash-popup-item').length, COMMANDS.length, 'the list does not show every command');
  } finally { v.dispose(); }
});

test('picking a command with input by a click leaves "/<command> <sentence>" in the field and sends nothing; Enter then sends that text as one prompt', async () => {
  const v = await viewOn('R1');
  try {
    await ready(v);
    await v.type('fix the tests');
    await v.click(slashButton(v));
    await v.click(itemNamed(v, 'refactor'));
    assert.equal(field(v).value, '/refactor fix the tests', 'the command did not go in front of the sentence');
    assert.equal(field(v).placeholder, 'what to refactor', 'the hint is not set');
    assert.equal(prompts(v).length, 0, 'picking sent a prompt');
    assert.ok(!popupOpen(v), 'the list did not close');
    await enterSendsOnePrompt(v, '/refactor fix the tests');
  } finally { v.dispose(); }
});

test('picking a command with input by Enter leaves "/<command> <sentence>" in the field and sends nothing; Enter then sends that text as one prompt', async () => {
  const v = await viewOn('R1');
  try {
    await ready(v);
    await v.type('fix the tests');
    await v.click(slashButton(v));
    await v.key('Enter');
    assert.equal(field(v).value, '/refactor fix the tests', 'Enter did not put the command in front of the sentence');
    assert.equal(prompts(v).length, 0, 'picking sent a prompt');
    await enterSendsOnePrompt(v, '/refactor fix the tests');
  } finally { v.dispose(); }
});

test('picking a command with input by Tab leaves "/<command> <sentence>" in the field and sends nothing; Enter then sends that text as one prompt', async () => {
  const v = await viewOn('R1');
  try {
    await ready(v);
    await v.type('fix the tests');
    await v.click(slashButton(v));
    await v.key('Tab');
    assert.equal(field(v).value, '/refactor fix the tests', 'Tab did not put the command in front of the sentence');
    assert.equal(prompts(v).length, 0, 'picking sent a prompt');
    await enterSendsOnePrompt(v, '/refactor fix the tests');
  } finally { v.dispose(); }
});

test('picking a command without input by a click leaves "/<command> <sentence>" in the field and sends nothing', async () => {
  const v = await viewOn('R1');
  try {
    await ready(v);
    await v.type('fix the tests');
    await v.click(slashButton(v));
    await v.click(itemNamed(v, 'memo'));
    assert.equal(field(v).value, '/memo fix the tests', 'the command did not go in front of the sentence');
    assert.equal(prompts(v).length, 0, 'picking a command without input sent a prompt');
    assert.ok(!popupOpen(v), 'the list did not close');
  } finally { v.dispose(); }
});

test('picking a command without input by Enter leaves "/<command> <sentence>" in the field and sends nothing', async () => {
  const v = await viewOn('R1');
  try {
    await ready(v);
    await v.type('fix the tests');
    await v.click(slashButton(v));
    await v.key('ArrowDown');
    await v.key('Enter');
    assert.equal(field(v).value, '/memo fix the tests', 'Enter did not put the command in front of the sentence');
    assert.equal(prompts(v).length, 0, 'picking a command without input sent a prompt');
  } finally { v.dispose(); }
});

test('picking a command without input by Tab leaves "/<command> <sentence>" in the field and sends nothing', async () => {
  const v = await viewOn('R1');
  try {
    await ready(v);
    await v.type('fix the tests');
    await v.click(slashButton(v));
    await v.key('ArrowDown');
    await v.key('Tab');
    assert.equal(field(v).value, '/memo fix the tests', 'Tab did not put the command in front of the sentence');
    assert.equal(prompts(v).length, 0, 'picking a command without input sent a prompt');
  } finally { v.dispose(); }
});

test('with an empty field, a command without input is sent at once and the field is empty', async () => {
  const v = await viewOn('R1');
  try {
    await ready(v);
    await v.click(slashButton(v));
    await v.click(itemNamed(v, 'memo'));
    await v.settle(() => prompts(v).length > 0);
    assert.equal(prompts(v).length, 1, 'the command was not sent');
    assert.equal(prompts(v)[0].message.params.prompt[0].text, '/memo');
    assert.equal(field(v).value, '', 'the field is not empty after the command is sent');
  } finally { v.dispose(); }
});

test('with an empty field, a command with input makes the field read "/<command> " and sends nothing', async () => {
  const v = await viewOn('R1');
  try {
    await ready(v);
    await v.click(slashButton(v));
    await v.click(itemNamed(v, 'refactor'));
    assert.equal(field(v).value, '/refactor ', 'the field does not read "/refactor "');
    assert.equal(prompts(v).length, 0, 'a command with input was sent');
  } finally { v.dispose(); }
});

test('"/ref some words" opened with the button shows only refactor, and picking it reads "/refactor some words"', async () => {
  const v = await viewOn('R1');
  try {
    await ready(v);
    await v.type('/ref some words');
    await v.click(slashButton(v));
    assert.deepEqual(listed(v), ['/refactor'], 'the list is not filtered by the first word of the text');
    await v.click(itemNamed(v, 'refactor'));
    assert.equal(field(v).value, '/refactor some words', 'the first word was not replaced and the rest kept');
    assert.equal(prompts(v).length, 0);
  } finally { v.dispose(); }
});

test('a typed "/zz" narrows the list to the one command it starts', async () => {
  const v = await viewOn('R1');
  try {
    await ready(v);
    await v.type('/zz');
    assert.deepEqual(listed(v), ['/zzextra']);
  } finally { v.dispose(); }
});

test('typing into the field closes a list the / button opened', async () => {
  const v = await viewOn('R1');
  try {
    await ready(v);
    await v.click(slashButton(v));
    assert.ok(popupOpen(v), 'the list is not open after the button');
    await v.type('x');
    assert.ok(!popupOpen(v), 'typing did not close the list the button opened');
  } finally { v.dispose(); }
});

test('Esc closes a list the / button opened and leaves the text in the field', async () => {
  const v = await viewOn('R1');
  try {
    await ready(v);
    await v.type('fix the tests');
    await v.click(slashButton(v));
    await v.key('Escape');
    assert.ok(!popupOpen(v), 'Esc did not close the list');
    assert.equal(field(v).value, 'fix the tests', 'Esc changed the text');
  } finally { v.dispose(); }
});

test('with a session the agent sent no commands for, the / button with a sentence says so in one sentence and keeps the text', async () => {
  const v = await viewOn('R1', { without: isAvailableCommands });
  try {
    await v.connect();
    await v.settle();
    await v.type('fix the tests');
    await v.click(slashButton(v));
    assert.match(v.$('.slash-popup').textContent, /The agent sent no commands for this session, so there is nothing to pick here\./);
    assert.equal(field(v).value, 'fix the tests', 'the text changed');
  } finally { v.dispose(); }
});
