// The Comments screen: the pure model of the critic marks (read, comment, suggest, apply) and the screen on a fake host.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const fixture = fs.readFileSync(path.join(here, 'fixtures', 'callouts.md'), 'utf8');
const { marks, applyEdit, comment, suggestChange, commentsView } = await import('../dist/comments-model.js');

// The five-mark text of the fixture: a comment, a suggested change (removal then addition), the hand-typed addition and removal.
function fiveMarkText() {
  const s1 = 'The first sentence gets a comment made with the command.';
  const commentEnd = fixture.indexOf(s1) + s1.length - 1;
  const afterComment = applyEdit(fixture, comment(commentEnd, 'shorten this'));
  const start = afterComment.indexOf('an old name');
  const end = start + 'an old name'.length;
  return applyEdit(afterComment, suggestChange(afterComment, start, end, 'a new name'));
}

test('marks of the fixture finds an addition and a removal, and none inside the fenced block', () => {
  const found = marks(fixture);
  assert.equal(found.length, 2);
  assert.equal(found[0].kind, 'ADDITION');
  assert.equal(found[0].text, 'by hand');
  assert.equal(found[1].kind, 'REMOVAL');
  assert.equal(found[1].text, 'typed by hand');
});

test('the fixture with a comment and a suggested change has five marks: one comment, two additions, two removals', () => {
  const found = fiveMarkText();
  const all = marks(found);
  assert.equal(all.length, 5);
  assert.equal(all.filter((m) => m.kind === 'COMMENT').length, 1);
  assert.equal(all.filter((m) => m.kind === 'ADDITION').length, 2);
  assert.equal(all.filter((m) => m.kind === 'REMOVAL').length, 2);
});

test('commentsView of the five-mark text gives five callouts in document order, with their kinds, classNames and titles, and the fenced mark as text', () => {
  const text = fiveMarkText();
  const view = commentsView(text);
  const callouts = view.segments.filter((s) => s.kind === 'callout');
  assert.equal(view.callouts, 5);
  assert.equal(callouts.length, 5);
  assert.deepEqual(
    callouts.map((c) => [c.mark, c.className, c.title]),
    [
      ['COMMENT', 'jawata-comment', 'comment'],
      ['REMOVAL', 'jawata-removal', 'suggested removal'],
      ['ADDITION', 'jawata-addition', 'suggested addition'],
      ['ADDITION', 'jawata-addition', 'suggested addition'],
      ['REMOVAL', 'jawata-removal', 'suggested removal'],
    ],
  );
  assert.equal(callouts[0].text, 'shorten this');
  const textSegments = view.segments.filter((s) => s.kind === 'text');
  assert.ok(textSegments.some((s) => s.text.includes('{>>a mark inside code stays text<<}')));
});

test('a mark inside an inline code span, an unclosed mark, and a mark across a blank line each give no callout and stay text', () => {
  for (const sample of ['use `{>>x<<}` here', 'a {>>open comment and more', 'a {>>one\n\ntwo<<} b']) {
    assert.equal(marks(sample).length, 0, sample);
    const view = commentsView(sample);
    assert.equal(view.callouts, 0, sample);
    assert.equal(view.segments.length, 1, sample);
    assert.equal(view.segments[0].kind, 'text');
    assert.equal(view.segments[0].text, sample);
  }
});

test('a mark inside another mark is part of the outer one: one callout', () => {
  const sample = '{++outer {>>inner<<} text++}';
  const found = marks(sample);
  assert.equal(found.length, 1);
  assert.equal(found[0].kind, 'ADDITION');
  assert.equal(found[0].text, 'outer {>>inner<<} text');
  assert.equal(commentsView(sample).callouts, 1);
});

test('the text of the segments joined back equals the document, byte for byte', () => {
  const text = fiveMarkText();
  const joined = commentsView(text).segments
    .map((s) => (s.kind === 'text' ? s.text : text.slice(s.start, s.end)))
    .join('');
  assert.equal(joined, text);
});

test('commentsView of a text with no marks has one text segment and no callouts', () => {
  const view = commentsView('plain text only');
  assert.equal(view.callouts, 0);
  assert.equal(view.segments.length, 1);
  assert.equal(view.segments[0].kind, 'text');
  assert.equal(view.segments[0].text, 'plain text only');
});

test('commentsView of an empty text has no segment and no callouts', () => {
  const view = commentsView('');
  assert.equal(view.callouts, 0);
  assert.equal(view.segments.length, 0);
});

// ---- the screen on a jsdom page and a fake host ----
import { JSDOM } from 'jsdom';

const dom = new JSDOM('<!doctype html><html><head></head><body></body></html>', { pretendToBeVisual: true });
globalThis.window = dom.window;
globalThis.document = dom.window.document;
globalThis.IS_REACT_ACT_ENVIRONMENT = false;
const realInterval = globalThis.setInterval;
globalThis.setInterval = (...args) => realInterval(...args).unref();

const { mountScreen } = await import('../dist/index.js');

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function until(check, what) {
  for (let i = 0; i < 300; i++) {
    if (check()) { return; }
    await sleep(10);
  }
  assert.fail(`timed out waiting for: ${what}`);
}

function fakeHost({ answer = null, text = '', readError = null } = {}) {
  const calls = { openDialog: [], readDocument: [] };
  const host = {
    calls,
    theme: () => 'light',
    openDialog: async (options) => { calls.openDialog.push(options); return answer; },
    readDocument: async (p) => {
      calls.readDocument.push(p);
      if (readError) { throw readError; }
      return host.text;
    },
    text,
  };
  return host;
}

async function withScreen(host, body) {
  const el = document.createElement('div');
  document.body.append(el);
  const handle = mountScreen(el, host, 'comments');
  try {
    await body(el, handle);
  } finally {
    handle.unmount();
  }
}

const openButton = (el) => [...el.querySelectorAll('button')].find((b) => b.textContent === 'Open…');

test('at the start the screen says no document is open, has an Open… button, and reads nothing', async () => {
  const host = fakeHost();
  await withScreen(host, async (el) => {
    await until(() => el.textContent.includes('No document open. Choose a Markdown file with Open…'), 'the start sentence');
    assert.ok(openButton(el));
    assert.equal(host.calls.readDocument.length, 0);
  });
});

test('pressing Open… asks the host for one Markdown file, and when the answer is null nothing else is called', async () => {
  const host = fakeHost({ answer: null });
  await withScreen(host, async (el) => {
    await until(() => openButton(el), 'the Open button');
    openButton(el).click();
    await until(() => host.calls.openDialog.length === 1, 'one openDialog call');
    await sleep(30);
    assert.deepEqual(host.calls.openDialog, [{ title: 'Open a Markdown file', extensions: ['md', 'markdown'] }]);
    assert.equal(host.calls.readDocument.length, 0);
    assert.ok(el.textContent.includes('No document open. Choose a Markdown file with Open…'));
  });
});

test('a chosen path is read once and shown in a code element, and the five-mark text shows five callouts with the fenced mark as text', async () => {
  const host = fakeHost({ answer: '/docs/callouts.md', text: fiveMarkText() });
  await withScreen(host, async (el) => {
    await until(() => openButton(el), 'the Open button');
    openButton(el).click();
    await until(() => el.querySelector('.comments-doc'), 'the document');
    assert.deepEqual(host.calls.readDocument, ['/docs/callouts.md']);
    assert.equal(el.querySelector('code').textContent, '/docs/callouts.md');
    assert.equal(el.querySelectorAll('.jawata-comment').length, 1);
    assert.equal(el.querySelectorAll('.jawata-addition').length, 2);
    assert.equal(el.querySelectorAll('.jawata-removal').length, 2);
    for (const node of el.querySelectorAll('.jawata-comment')) { assert.equal(node.getAttribute('title'), 'comment'); }
    for (const node of el.querySelectorAll('.jawata-addition')) { assert.equal(node.getAttribute('title'), 'suggested addition'); }
    for (const node of el.querySelectorAll('.jawata-removal')) { assert.equal(node.getAttribute('title'), 'suggested removal'); }
    assert.ok(el.textContent.includes('{>>a mark inside code stays text<<}'));
    assert.equal(el.querySelectorAll('.jawata-comment, .jawata-addition, .jawata-removal').length, 5);
  });
});

test('a comment whose text is markup is shown as that text, not as markup', async () => {
  const host = fakeHost({ answer: '/d.md', text: 'a {>><b>x</b> & y<<} b' });
  await withScreen(host, async (el) => {
    await until(() => openButton(el), 'the Open button');
    openButton(el).click();
    await until(() => el.querySelector('.jawata-comment'), 'the comment');
    assert.ok(el.querySelector('.jawata-comment').textContent.includes('<b>x</b> & y'));
    assert.equal(el.querySelector('b'), null);
  });
});

test('a failed read shows Could not read with the path and the cause in a screen-error element, and no callout', async () => {
  const host = fakeHost({ answer: '/x/nope.md', readError: new Error('no such file') });
  await withScreen(host, async (el) => {
    await until(() => openButton(el), 'the Open button');
    openButton(el).click();
    await until(() => el.querySelector('.screen-error'), 'the error');
    assert.equal(el.querySelector('.screen-error').textContent, 'Could not read /x/nope.md: no such file');
    assert.equal(el.querySelectorAll('.jawata-comment, .jawata-addition, .jawata-removal').length, 0);
  });
});

test('a document with no marks shows its text and says No comments or changes in this document.', async () => {
  const host = fakeHost({ answer: '/plain.md', text: 'plain words only' });
  await withScreen(host, async (el) => {
    await until(() => openButton(el), 'the Open button');
    openButton(el).click();
    await until(() => el.textContent.includes('No comments or changes in this document.'), 'the no-marks sentence');
    assert.ok(el.textContent.includes('plain words only'));
  });
});

test('refresh reads the open document again with the same path, and before a document is open it reads nothing', async () => {
  const host = fakeHost({ answer: '/d.md', text: 'first' });
  await withScreen(host, async (el, handle) => {
    await handle.refresh();
    assert.equal(host.calls.readDocument.length, 0);
    await until(() => openButton(el), 'the Open button');
    openButton(el).click();
    await until(() => el.textContent.includes('first'), 'the first text');
    host.text = 'second';
    await handle.refresh();
    assert.deepEqual(host.calls.readDocument, ['/d.md', '/d.md']);
    await until(() => el.textContent.includes('second'), 'the refreshed text');
  });
});

test('mounting the comments screen shows no jawata has no screen named text', async () => {
  const host = fakeHost();
  await withScreen(host, async (el) => {
    await until(() => el.textContent.includes('No document open'), 'the start sentence');
    assert.ok(!el.textContent.includes('jawata has no screen named'));
  });
});

// ---- accept, reject, resolve: the model ----
const model = await import('../dist/comments-model.js');

test('actionsOf: a comment offers Resolve only; an addition or a removal offers Accept and Reject', () => {
  assert.deepEqual(model.actionsOf('COMMENT'), ['resolve']);
  assert.deepEqual(model.actionsOf('ADDITION'), ['accept', 'reject']);
  assert.deepEqual(model.actionsOf('REMOVAL'), ['accept', 'reject']);
});

test('editFor on each mark and each action it offers changes only the mark, to the text the action names', () => {
  const text = fiveMarkText();
  const middles = {
    'ADDITION accept': (m) => m.text,
    'REMOVAL accept': () => '',
    'ADDITION reject': () => '',
    'REMOVAL reject': (m) => m.text,
    'COMMENT resolve': () => '',
  };
  for (const mark of marks(text)) {
    for (const action of model.actionsOf(mark.kind)) {
      const edit = model.editFor(text, mark.start, action);
      assert.ok(edit, `${mark.kind} ${action}`);
      const out = applyEdit(text, edit);
      const middle = middles[`${mark.kind} ${action}`](mark);
      assert.equal(out, text.slice(0, mark.start) + middle + text.slice(mark.end), `${mark.kind} ${action}`);
      assert.ok(out.startsWith(text.slice(0, mark.start)), `${mark.kind} ${action} prefix`);
      assert.ok(out.endsWith(text.slice(mark.end)), `${mark.kind} ${action} suffix`);
    }
  }
});

test('editFor answers null for an offset inside no mark, and for an action the mark does not offer', () => {
  const text = fiveMarkText();
  assert.equal(model.editFor(text, text.indexOf('The first sentence'), 'accept'), null);
  const all = marks(text);
  const comment = all.find((m) => m.kind === 'COMMENT');
  const addition = all.find((m) => m.kind === 'ADDITION');
  const removal = all.find((m) => m.kind === 'REMOVAL');
  assert.equal(model.editFor(text, addition.start, 'resolve'), null);
  assert.equal(model.editFor(text, removal.start, 'resolve'), null);
  assert.equal(model.editFor(text, comment.start, 'accept'), null);
  assert.equal(model.editFor(text, comment.start, 'reject'), null);
  assert.equal(model.editFor(text, addition.start, 'edit'), null);
});

test('in {--old--}{++new++} an accept at the addition first offset replaces the addition only, not the removal', () => {
  const sample = '{--old--}{++new++}';
  const edit = model.editFor(sample, 9, 'accept');
  assert.deepEqual(edit, { offset: 9, length: 9, replacement: 'new' });
  assert.equal(applyEdit(sample, edit), '{--old--}new');
});

test('the last character of a mark finds that mark, and the end offset of the last mark finds none', () => {
  const text = fiveMarkText();
  for (const mark of marks(text)) {
    const first = model.actionsOf(mark.kind)[0];
    assert.deepEqual(model.editFor(text, mark.end - 1, first), model.editFor(text, mark.start, first), mark.kind);
  }
  const last = marks(text).at(-1);
  assert.equal(model.editFor(text, last.end, model.actionsOf(last.kind)[0]), null);
});

// ---- accept, reject, resolve: the screen on a fake host that writes ----
function fileHost({ writeError = null } = {}) {
  const host = {
    text: fiveMarkText(),
    calls: { openDialog: [], readDocument: [], writeDocument: [] },
    theme: () => 'light',
    openDialog: async (options) => { host.calls.openDialog.push(options); return '/docs/callouts.md'; },
    readDocument: async (p) => { host.calls.readDocument.push(p); return host.text; },
    writeDocument: async (p, text, expected) => {
      host.calls.writeDocument.push([p, text, expected]);
      if (writeError) { throw writeError; }
      host.text = text;
      return null;
    },
  };
  return host;
}

async function openFile(el) {
  await until(() => openButton(el), 'the Open button');
  openButton(el).click();
  await until(() => el.querySelector('.comments-doc'), 'the document');
}

function calloutNamed(el, cls, text) {
  return [...el.querySelectorAll(`.${cls}`)].find((n) => n.textContent.replace(/^💬 /, '') === text);
}

function actionButton(el, cls, text, label) {
  const callout = calloutNamed(el, cls, text);
  return [...callout.nextElementSibling.querySelectorAll('button')].find((b) => b.textContent === label);
}

test('nothing writes by itself: after opening the document writeDocument was not called', async () => {
  const host = fileHost();
  await withScreen(host, async (el) => {
    await openFile(el);
    await sleep(30);
    assert.equal(host.calls.writeDocument.length, 0);
  });
});

test('each comment is followed by one Resolve button, each addition or removal by Accept and Reject, and no other buttons beside Open…', async () => {
  const host = fileHost();
  await withScreen(host, async (el) => {
    await openFile(el);
    for (const node of el.querySelectorAll('.jawata-comment')) {
      assert.deepEqual([...node.nextElementSibling.querySelectorAll('button')].map((b) => b.textContent), ['Resolve']);
    }
    for (const node of el.querySelectorAll('.jawata-addition, .jawata-removal')) {
      assert.deepEqual([...node.nextElementSibling.querySelectorAll('button')].map((b) => b.textContent), ['Accept', 'Reject']);
    }
    for (const node of el.querySelectorAll('.jawata-comment, .jawata-addition, .jawata-removal')) {
      assert.equal(node.querySelector('button'), null);
    }
    const labels = [...el.querySelectorAll('button')].map((b) => b.textContent);
    assert.ok(labels.includes('Open…'));
    assert.equal(labels.filter((l) => l !== 'Open…').length, 9);
  });
});

test('Accept of the hand-typed addition writes its text in place of the mark, with the old text as expected, and the page shows the new text', async () => {
  const host = fileHost();
  const old = host.text;
  await withScreen(host, async (el) => {
    await openFile(el);
    actionButton(el, 'jawata-addition', 'by hand', 'Accept').click();
    await until(() => host.calls.writeDocument.length === 1, 'the write');
    assert.deepEqual(host.calls.writeDocument, [['/docs/callouts.md', old.replace('{++by hand++}', 'by hand'), old]]);
    await until(() => el.querySelectorAll('.jawata-comment, .jawata-addition, .jawata-removal').length === 4, 'four callouts');
    assert.equal(calloutNamed(el, 'jawata-addition', 'by hand'), undefined);
    assert.ok(el.textContent.includes('by hand'));
    assert.equal(host.text, old.replace('{++by hand++}', 'by hand'));
  });
});

test('Reject of the hand-typed addition, Accept and Reject of the hand-typed removal, and Resolve of the comment each write the text the spec names, nothing else changed', async () => {
  const cases = [
    ['jawata-addition', 'by hand', 'Reject', (t) => t.replace('{++by hand++}', '')],
    ['jawata-removal', 'typed by hand', 'Accept', (t) => t.replace('{--typed by hand--}', '')],
    ['jawata-removal', 'typed by hand', 'Reject', (t) => t.replace('{--typed by hand--}', 'typed by hand')],
    ['jawata-comment', 'shorten this', 'Resolve', (t) => t.replace('{>>shorten this<<}', '')],
  ];
  for (const [cls, text, label, expected] of cases) {
    const host = fileHost();
    const old = host.text;
    await withScreen(host, async (el) => {
      await openFile(el);
      actionButton(el, cls, text, label).click();
      await until(() => host.calls.writeDocument.length === 1, `the ${label} write`);
      assert.deepEqual(host.calls.writeDocument, [['/docs/callouts.md', expected(old), old]], label);
    });
  }
});

test('a write refused as changed since it was read shows Could not change with the path in screen-error, reads the file once more, and keeps the message', async () => {
  const host = fileHost({ writeError: new Error('changed since it was read; not written') });
  await withScreen(host, async (el) => {
    await openFile(el);
    const readsBefore = host.calls.readDocument.length;
    actionButton(el, 'jawata-addition', 'by hand', 'Accept').click();
    await until(() => el.querySelector('.screen-error'), 'the error');
    assert.equal(el.querySelector('.screen-error').textContent, 'Could not change /docs/callouts.md: changed since it was read; not written');
    await until(() => host.calls.readDocument.length === readsBefore + 1, 'one more read');
    await sleep(30);
    assert.equal(host.calls.readDocument.length, readsBefore + 1);
    assert.equal(el.querySelectorAll('.jawata-comment, .jawata-addition, .jawata-removal').length, 5);
    assert.equal(el.querySelector('.screen-error').textContent, 'Could not change /docs/callouts.md: changed since it was read; not written');
  });
});

