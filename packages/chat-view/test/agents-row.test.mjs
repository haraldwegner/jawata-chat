// What one agent's row of the Agent Control panel shows and does, on R12: its figures, what it said and called, its brief and its brain.
// The tree and the team are in agents.test.mjs.
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { act, closeDom, viewOn, sleep } from './dom.mjs';
import { hireUpdates, title, post, intentsOf, ready } from './agents-shared.mjs';

after(closeDom);

test('R12: a row shows the seat with its command, the brain, state, time, tokens, the first line of the brief and a cost only when the agent sent one; every part has a mouseover', async () => {
  const v = await viewOn('R12', { role: 'agents' });
  try {
    await ready(v);
    const upTo = hireUpdates.findIndex(u => u.sessionUpdate === 'tool_call' && u._meta['jawata/hire'].planId === 'p-dev') + 1;
    for (const update of hireUpdates.slice(0, upTo)) { await post(v, update); }
    const pm = v.$('.hire[data-plan-id="p-pm"]');
    assert.equal(pm.querySelector('.hire-seat').textContent.replace(/\s+/g, ' ').trim(), 'pm (/pm)');
    assert.equal(pm.querySelector('.brain-btn').textContent, 'claude · sonnet ▾');
    assert.equal(pm.querySelector('.hire-state').textContent, 'running');
    assert.equal(pm.querySelector('.hire-task').textContent, 'Brief: Run sprint 28i: keep the plan\'s stages moving and report at each checkpoint.');
    assert.equal(pm.querySelector('.hire-task').getAttribute('title'), 'The first line of what this agent was asked to do', 'the mouseover explains the line and does not carry the brief');
    assert.equal(pm.querySelector('.hire-cost'), null, 'the pm sent no cost: no cost shows, and not $0.000');
    const ce = v.$('.hire[data-plan-id="p-ce"]');
    assert.equal(ce.querySelector('.hire-state').textContent, 'compacting');
    assert.match(ce.querySelector('.hire-cost').textContent, /^\$0\.0\d+$/, 'the chief engineer sent a cost');
    assert.equal(ce.querySelector('.hire-tokens').textContent, '12.0k tokens');
    for (const el of v.$$('.hire-row span:not(.brain-wrap), .hire-row button')) { assert.ok(el.closest('[title], [aria-label]'), `${el.className} has a mouseover, its own or its parent's`); }
  } finally { v.dispose(); }
});

test('R12: what an agent said is folded until asked for; unfolding asks for it, shows it read-only, and folding hides it again; an empty one says so', async () => {
  const v = await viewOn('R12', { role: 'agents' });
  try {
    await ready(v);
    // The recording has no transcript to give, so the core would answer "missing" at once; here the core is slow, so the page is seen while it waits.
    const deliver = v.port.deliver.bind(v.port);
    v.port.deliver = async (intent) => { if (intent.type === 'openTranscript') { return; } await deliver(intent); };
    const intents = await intentsOf(v);
    await post(v, hireUpdates[0]);
    assert.ok(!v.$('.hire-transcript'), 'folded by default');
    assert.equal(v.$('.hire-fold').getAttribute('aria-expanded'), 'false');
    await v.click(v.$('.hire-fold'));
    assert.deepEqual(intents.filter(i => i.type === 'openTranscript'), [{ type: 'openTranscript', planId: 'p-pm' }]);
    assert.ok(v.$('.hire-transcript-wait'), 'it says it is loading');
    await act(async () => { v.port.post({ type: 'hireTranscript', planId: 'p-pm', turns: [{ role: 'user', text: 'Run the sprint' }, { role: 'tool', text: 'Read Foo.java' }, { role: 'assistant', text: 'Starting with S22' }, { role: 'tool', text: 'Edit Foo.java' }] }); });
    const pane = v.$('.hire-transcript');
    assert.deepEqual(v.$$('.hire-turn').map(e => e.textContent.replace(/\s+/g, ' ').trim()), ['Read Foo.java', 'Edit Foo.java'], 'only the calls');
    assert.doesNotMatch(pane.textContent, /Run the sprint/, 'the brief is not in the fold');
    assert.doesNotMatch(pane.textContent, /Starting with S22/, 'nor are the words of the agent');
    assert.equal(pane.querySelectorAll('input, textarea, select, button, [contenteditable]').length, 0, 'nothing in it can be typed into');
    assert.equal(pane.getAttribute('role'), 'log');
    await v.click(v.$('.hire-fold'));
    assert.ok(!v.$('.hire-transcript'), 'it folds again');
    await act(async () => { v.port.post({ type: 'hireTranscript', planId: 'p-pm', turns: [] }); });
    await v.click(v.$('.hire-fold'));
    assert.equal(v.$('.hire-transcript-empty').textContent, 'No calls recorded for this agent.');
    await v.click(v.$('.hire-fold'));
    await act(async () => { v.port.post({ type: 'hireTranscript', planId: 'p-pm', turns: [{ role: 'user', text: 'Run the sprint' }, { role: 'assistant', text: 'Starting with S22' }] }); });
    await v.click(v.$('.hire-fold'));
    assert.equal(v.$('.hire-transcript-empty').textContent, 'No calls recorded for this agent.', 'a brief and words alone are no calls');
    assert.equal(v.$$('.hire-turn').length, 0);
  } finally { v.dispose(); }
});

test('aHiresFoldListsItsCallsAndNotTheAssistantsWords', async () => {
  const v = await viewOn('R12', { role: 'agents' });
  try {
    await ready(v);
    const deliver = v.port.deliver.bind(v.port);
    v.port.deliver = async (intent) => { if (intent.type === 'openTranscript') { return; } await deliver(intent); };
    const hire = (planId) => ({ sessionUpdate: 'tool_call', toolCallId: 't-' + planId, title: 'dev', kind: 'execute', status: 'in_progress',
      _meta: { 'jawata/hire': { planId, seat: 'developer', seatCommand: '/developer', task: 'the brief of ' + planId, brain: 'claude', model: 'sonnet', state: 'running', elapsedMs: 1000, tokens: 10 } } });
    await post(v, hire('h1'));
    await post(v, hire('h2'));
    const fold = (id) => v.$(`.hire[data-plan-id="${id}"] .hire-fold`);
    assert.ok(fold('h1') && fold('h2'), 'each hire has the same fold');
    await v.click(fold('h1'));
    await act(async () => { v.port.post({ type: 'hireTranscript', planId: 'h1', turns: [
      { role: 'user', text: 'the brief of h1, in full words' }, { role: 'tool', text: 'Read A.java' }, { role: 'tool', text: 'Edit A.java' }, { role: 'assistant', text: 'I changed the file as asked' }] }); });
    const lines = (id) => v.$$(`.hire[data-plan-id="${id}"] .hire-transcript .hire-turn`).map(e => e.textContent.replace(/\s+/g, ' ').trim());
    assert.deepEqual(lines('h1'), ['Read A.java', 'Edit A.java'], 'exactly the two calls');
    const pane = v.$('.hire[data-plan-id="h1"] .hire-transcript');
    assert.doesNotMatch(pane.textContent, /in full words/, 'not the brief');
    assert.doesNotMatch(pane.textContent, /I changed the file/, 'not the assistant\'s words');
    await v.click(fold('h2'));
    await act(async () => { v.port.post({ type: 'hireTranscript', planId: 'h2', turns: [{ role: 'tool', text: 'Write B.java' }, { role: 'assistant', text: 'finished B' }] }); });
    assert.deepEqual(lines('h2'), ['Write B.java'], 'the same fold on the second hire lists its calls only');
    assert.doesNotMatch(v.$('.hire[data-plan-id="h2"] .hire-transcript').textContent, /finished B/);
  } finally { v.dispose(); }
});

test('28h z36: a hire whose transcript is missing says so on its own row, draws no call line and sends the chat no error', async () => {
  const v = await viewOn('R12', { role: 'agents' });
  try {
    await ready(v);
    const posted = [];
    const post0 = v.port.post.bind(v.port);
    v.port.post = (m) => { posted.push(m); return post0(m); };
    await post(v, hireUpdates[0]);
    await v.click(v.$('.hire-fold'));
    await act(async () => { v.port.post({ type: 'hireTranscript', planId: 'p-pm', turns: [{ role: 'missing', text: 'no hire p-pm was seen by this agent' }] }); });
    const missing = v.$('.hire[data-plan-id="p-pm"] .hire-transcript-missing');
    assert.ok(missing, 'the row says it');
    assert.equal(missing.textContent, 'This agent has no transcript for this hire.');
    assert.equal(missing.getAttribute('title'), 'no hire p-pm was seen by this agent');
    assert.equal(v.$$('.hire-turn').length, 0, 'no call line');
    assert.equal(posted.filter(m => m.type === 'error').length, 0, 'no error message reached the page');
    assert.ok(!v.$('.message.error'), 'and none is drawn');
  } finally { v.dispose(); }
});

test('R12: the brain control stores the next hire and the row keeps what this run started on', async () => {
  const v = await viewOn('R12', { role: 'agents' });
  try {
    await ready(v);
    const intents = await intentsOf(v);
    await post(v, hireUpdates[0]);
    assert.equal(v.$('.hire[data-plan-id="p-pm"] .brain-btn').textContent, 'claude · sonnet ▾');
    assert.ok(!v.$('.brain-menu'), 'closed until clicked');
    await v.click(v.$('.hire[data-plan-id="p-pm"] .brain-btn'));
    assert.equal(intents.filter(i => i.type === 'listBrains').length, 1, 'the list is asked for when first needed');
    await v.settle(() => v.$$('.brain-item').length > 0);
    // Old assertion: the running brain was marked '✓claude · sonnet' and a pick replaced the row.
    // The mark is the stored choice. Nothing is stored yet, so nothing is marked. The row stays what this run started on.
    assert.equal(v.$('.brain-menu-note').textContent, 'applies from the next hire of this seat');
    assert.deepEqual(v.$$('.brain-item').map(e => e.textContent), ['claude · sonnet', 'claude · haiku', 'claude · opus', 'codex · gpt-5']);
    assert.equal(v.$('.brain-item[aria-selected="true"]'), null, 'nothing is stored yet');
    await act(async () => {
      v.port.post({ type: 'seatChoice', seat: 'pm', brain: 'codex', model: 'gpt-5', applies: 'applies from the next hire of this seat' });
    });
    await v.settle(() => v.$('.brain-item[aria-selected="true"]')?.textContent === '✓codex · gpt-5');
    assert.equal(v.$('.hire[data-plan-id="p-pm"] .brain-btn').textContent, 'claude · sonnet ▾', 'the row still shows what this run started on');
    // 28h z187: each model says what choosing it does
    assert.deepEqual(v.$$('.brain-item').map(e => e.getAttribute('title')),
      ['The next hire of pm starts on claude · sonnet.', 'The next hire of pm starts on claude · haiku.',
        'The next hire of pm starts on claude · opus.', 'codex · gpt-5 is what the next hire of pm starts on.']);
    await v.click(v.$$('.brain-item').find(e => e.textContent.includes('codex')));
    assert.deepEqual(intents.filter(i => i.type === 'chooseBrain'), [], 'the stored choice is not asked for again');
    await v.click(v.$('.hire[data-plan-id="p-pm"] .brain-btn'));
    await v.settle(() => v.$$('.brain-item').length > 0);
    await v.click(v.$$('.brain-item').find(e => e.textContent.includes('haiku')));
    assert.deepEqual(intents.filter(i => i.type === 'chooseBrain'), [{ type: 'chooseBrain', planId: 'p-pm', brain: 'claude', model: 'haiku' }]);
  } finally { v.dispose(); }
});

test('28hb-138: a hire that has ended shows the program and model of its record as text, with no menu; a working hire keeps its menu', async () => {
  // his words 2026-12-08: 'The earlier ones are history. So the current hires should be changeable. But the history should be fixed.'
  const v = await viewOn('R12', { role: 'agents' });
  try {
    await ready(v);
    const hire = (planId, state) => ({ sessionUpdate: 'tool_call', toolCallId: 't-' + planId, title: 'developer', kind: 'execute', status: 'in_progress',
      _meta: { 'jawata/hire': { planId, seat: 'developer', seatCommand: '/developer', task: 'task of ' + planId, brain: 'claude-code', model: 'Haiku 5.5', state, elapsedMs: 1000, tokens: 10 } } });
    for (const ended of ['done', 'failed']) {
      await post(v, hire('p-' + ended, ended));
      const row = v.$(`.hire[data-plan-id="p-${ended}"]`);
      assert.equal(Boolean(row.querySelector('.brain-btn')), false, `a ${ended} hire still has a menu`);
      const text = row.querySelector('.brain-fixed');
      assert.equal(text?.textContent, 'claude-code · Haiku 5.5', `a ${ended} hire does not show what its run used`);
      assert.match(String(text?.getAttribute('title')), /Seats page/, 'the mouseover does not say where the next hire\'s program is set');
    }
    await post(v, hire('p-run', 'running'));
    assert.equal(v.$('.hire[data-plan-id="p-run"] .brain-btn')?.textContent, 'claude-code · Haiku 5.5 ▾', 'CONTROL: a working hire lost its menu');
  } finally { v.dispose(); }
});

test('28hb-135: Agent Control shows each agent the engine says cannot load or be hired, and takes the line away when it can again', async () => {
  const v = await viewOn('R12', { role: 'agents' });
  try {
    await ready(v);
    const notice = (agent, why) => ({ sessionUpdate: 'session_info_update', _meta: { 'jawata/loadError': { agent, why } } });
    await post(v, notice('tester', 'tester: no program is set for it. A hire of it will be refused.'));
    await post(v, notice('developer', 'developer: Cursor is not logged in; log in with: cursor-agent login'));
    const lines = () => v.$$('.agents-not-loaded-line').map(e => e.textContent);
    assert.deepEqual(lines(), ['tester: no program is set for it. A hire of it will be refused.',
      'developer: Cursor is not logged in; log in with: cursor-agent login']);
    assert.ok(v.$('.agents-not-loaded')?.getAttribute('title'), 'the block has no mouseover');
    await post(v, notice('developer', ''));
    assert.deepEqual(lines(), ['tester: no program is set for it. A hire of it will be refused.'], 'a seat that can be hired again is still named');
  } finally { v.dispose(); }
});

test('28h z36: a hire\'s brief is one line and the rest of it is not shown', async () => {
  const v = await viewOn('R12', { role: 'agents' });
  try {
    await ready(v);
    const hire = { planId: 'p-x', seat: 'chief-engineer', name: 'Rafael', task: 'INSTRUCTION 1\nTOOL: Edit\nFILE: a.txt', brain: 'claude', model: '', state: 'running', elapsedMs: 0, tokens: 0 };
    await post(v, { sessionUpdate: 'tool_call', toolCallId: 'hx', title: 'hire', status: 'completed', kind: 'other', _meta: { 'jawata/hire': hire } });
    const row = v.$('.hire[data-plan-id="p-x"]');
    const task = row.querySelector('.hire-task');
    assert.equal(task.textContent, 'Brief: INSTRUCTION 1', 'one line, labelled');
    assert.equal(row.querySelector('.hire-task .hire-brief-label')?.textContent, 'Brief:');
    assert.equal(row.querySelector('.hire-row .hire-brief-label'), null, 'the agent\'s own row has no such label');
    assert.doesNotMatch(row.textContent, /TOOL: Edit/);
    assert.doesNotMatch(row.textContent, /FILE: a\.txt/);
    assert.doesNotMatch(task.getAttribute('title') ?? '', /TOOL: Edit|FILE: a\.txt|INSTRUCTION 1/, 'the mouseover does not carry the brief');
    assert.equal(row.querySelector('details.hire-task'), null, 'not a fold');
    assert.equal(row.querySelector('.hire-task-full'), null, 'no full text anywhere in the row');
    assert.equal(row.querySelector('.hire-task pre, .hire-task details, .hire-task summary'), null);
  } finally { v.dispose(); }
});

test('28h D57 (i): an opened agent that still works is asked again for what it said each time its card changes, so its calls so far show', async () => {
  const v = await viewOn('R12', { role: 'agents' });
  try {
    await ready(v);
    const intents = await intentsOf(v);
    const hire = { planId: 'p-y', seat: 'developer', task: 'Edit Foo', brain: 'claude', model: '', state: 'running', elapsedMs: 1000, tokens: 0 };
    await post(v, { sessionUpdate: 'tool_call', toolCallId: 'hy', title: 'hire', status: 'completed', kind: 'other', _meta: { 'jawata/hire': hire } });
    await v.click(v.$('.hire[data-plan-id="p-y"] .hire-fold'));
    await act(async () => { v.port.post({ type: 'hireTranscript', planId: 'p-y', turns: [{ role: 'user', text: 'Edit Foo' }, { role: 'tool', text: 'Read Foo.java' }] }); });
    assert.deepEqual(v.$$('.hire[data-plan-id="p-y"] .hire-turn').map(e => e.textContent.replace(/\s+/g, ' ').trim()), ['Read Foo.java'], 'its calls only');
    const asked = () => intents.filter(i => i.type === 'openTranscript' && i.planId === 'p-y').length;
    assert.equal(asked(), 1);
    await act(async () => { v.port.post({ type: 'hireChanged', hire: { ...hire, elapsedMs: 4000, tokens: 900 } }); });
    assert.equal(asked(), 2, 'asked again when the card changed');
  } finally { v.dispose(); }
});

test('28h Stage 27 (i), the ux look: a hire that has reported no tokens shows no tokens figure (not "0 tokens" beside a cost), and one that has shows it', async () => {
  const v = await viewOn('R12', { role: 'agents' });
  try {
    await ready(v);
    const hire = { planId: 'p-z', seat: 'developer', task: 'Edit Foo', brain: 'claude', model: '', state: 'done', elapsedMs: 10000, tokens: 0, costUsd: 0.12 };
    await post(v, { sessionUpdate: 'tool_call', toolCallId: 'hz', title: 'hire', status: 'completed', kind: 'other', _meta: { 'jawata/hire': hire } });
    assert.ok(!v.$('.hire[data-plan-id="p-z"] .hire-tokens'), 'a figure nobody reported was drawn as 0 tokens');
    assert.match(v.$('.hire[data-plan-id="p-z"] .hire-cost').textContent, /\$0\.12/, 'the cost it did report still shows');
    await act(async () => { v.port.post({ type: 'hireChanged', hire: { ...hire, tokens: 900 } }); });
    assert.equal(v.$('.hire[data-plan-id="p-z"] .hire-tokens').textContent, '900 tokens');
  } finally { v.dispose(); }
});

test('z97 an opened hire that still works is asked again when a call of it arrives, not on a clock', async () => {
  const v = await viewOn('R12', { role: 'agents' });
  try {
    await ready(v);
    const intents = await intentsOf(v);
    const hire = (planId, state) => ({ planId, seat: 'developer', task: 'Edit Foo', brain: 'claude', model: '', state, elapsedMs: 1000, tokens: 0 });
    const asked = (planId) => intents.filter(i => i.type === 'openTranscript' && i.planId === planId).length;
    const lines = (planId) => v.$$(`.hire[data-plan-id="${planId}"] .hire-turn`).map(e => e.textContent.replace(/\s+/g, ' ').trim());
    await post(v, { sessionUpdate: 'tool_call', toolCallId: 'h-run', title: 'hire', status: 'in_progress', kind: 'other', _meta: { 'jawata/hire': hire('p-run', 'running') } });
    await post(v, { sessionUpdate: 'tool_call', toolCallId: 'h-done', title: 'hire', status: 'completed', kind: 'other', _meta: { 'jawata/hire': hire('p-done', 'done') } });
    await v.click(v.$('.hire[data-plan-id="p-run"] .hire-fold'));
    await v.click(v.$('.hire[data-plan-id="p-done"] .hire-fold'));
    await act(async () => { v.port.post({ type: 'hireTranscript', planId: 'p-run', turns: [] }); v.port.post({ type: 'hireTranscript', planId: 'p-done', turns: [] }); });
    assert.equal(v.$('.hire[data-plan-id="p-run"] .hire-transcript-empty').textContent, 'No calls recorded for this agent.');
    assert.equal(asked('p-run'), 1);
    assert.equal(asked('p-done'), 1);
    await act(async () => { await sleep(3000); });
    assert.equal(asked('p-run'), 1, 'CLAIM: no clock: a working hire whose card and calls did not change is not asked again');
    assert.equal(asked('p-done'), 1, 'control: an ended hire is not asked again');
    await act(async () => { v.port.post({ type: 'hireTranscript', planId: 'p-run', turns: [{ role: 'tool', text: 'Read Foo.java' }] }); });
    assert.deepEqual(lines('p-run'), ['Read Foo.java'], 'its call shows while it is still running');
    assert.doesNotMatch(v.$('.hire[data-plan-id="p-run"]').textContent, /No calls recorded/);
    // the engine's list of running hires brings a new call for the opened hire: its card changes, so it is asked again
    await act(async () => { v.port.post({ type: 'teamTruth', running: [{ planId: 'p-run', name: 'Greta', seat: 'developer', task: 'Edit Foo', brief: 'Edit Foo', brain: 'claude', model: '',
      parentPlanId: '', elapsedMs: 1000, facts: { state: 'working', sinceSeconds: 3 }, calls: ['run_tests FirstTest'], answers: [] }] }); });
    assert.equal(asked('p-run'), 2, 'CLAIM: asked again when a call of it arrives on the engine\'s list');
    assert.equal(asked('p-done'), 1, 'control: the ended hire is still not asked again');
  } finally { v.dispose(); }
});

test('28h z85: a working agent\'s row shows the latest line it wrote about what it is doing, and an ended one shows none', async () => {
  const v = await viewOn('R12', { role: 'agents' });
  try {
    await ready(v);
    const hire = { planId: 'p-s', seat: 'developer', task: 'Edit Foo', brain: 'claude', model: '', state: 'running', elapsedMs: 10000, tokens: 0, step: 'renaming the field' };
    await post(v, { sessionUpdate: 'tool_call', toolCallId: 'hs', title: 'hire', status: 'in_progress', kind: 'other', _meta: { 'jawata/hire': hire } });
    const line = v.$('.hire[data-plan-id="p-s"] .hire-step');
    assert.equal(line?.textContent, 'Now: renaming the field');
    assert.match(line.getAttribute('title'), /latest line this agent wrote/);
    await act(async () => { v.port.post({ type: 'hireChanged', hire: { ...hire, state: 'done', step: undefined } }); });
    assert.ok(!v.$('.hire[data-plan-id="p-s"] .hire-step'), 'an ended agent still says what it is doing');
  } finally { v.dispose(); }
});

// 8f-b (banner half): each notice of an agent that cannot load carries a close control; a closed notice stays closed for the same words.
const noticeOf = (agent, why) => ({ sessionUpdate: 'session_info_update', _meta: { 'jawata/loadError': { agent, why } } });
const noticeLines = v => v.$$('.agents-not-loaded-line').map(e => e.textContent);
const closeOf = (v, index) => v.$$('.agents-not-loaded-line .agents-not-loaded-close')[index];

test('8f-b (a): a notice for developer has one line, and inside it a close button with the aria-label `Close this notice`', async () => {
  const v = await viewOn('R12', { role: 'agents' });
  try {
    await ready(v);
    await post(v, noticeOf('developer', 'developer: Cursor is not logged in; log in with: cursor-agent login'));
    assert.equal(v.$$('.agents-not-loaded .agents-not-loaded-line').length, 1, 'one line');
    const close = closeOf(v, 0);
    assert.ok(close, 'the line has a close button');
    assert.equal(close.getAttribute('aria-label'), 'Close this notice');
    assert.equal(close.closest('.agents-not-loaded-line')?.className, 'agents-not-loaded-line', 'the button is inside the line');
  } finally { v.dispose(); }
});

test('8f-b (b): a click on the close button removes that line; when it was the only line the whole `.agents-not-loaded` block is gone', async () => {
  const v = await viewOn('R12', { role: 'agents' });
  try {
    await ready(v);
    await post(v, noticeOf('developer', 'developer: Cursor is not logged in; log in with: cursor-agent login'));
    await v.click(closeOf(v, 0));
    assert.equal(v.$$('.agents-not-loaded-line').length, 0, 'the line is gone');
    assert.equal(v.$('.agents-not-loaded'), null, 'the banner is gone with its last line');
  } finally { v.dispose(); }
});

test('8f-b (c): with two notices, closing one leaves the other', async () => {
  const v = await viewOn('R12', { role: 'agents' });
  try {
    await ready(v);
    await post(v, noticeOf('developer', 'developer: Cursor is not logged in.'));
    await post(v, noticeOf('main', 'main: no program is set for it.'));
    await v.click(closeOf(v, 0));
    assert.deepEqual(noticeLines(v), ['main: no program is set for it.'], 'only developer was closed');
    assert.ok(v.$('.agents-not-loaded'), 'the banner stays for main');
  } finally { v.dispose(); }
});

test('8f-b (d): the same notice with the same words does not come back once closed; other words, or other words after an empty reason, show', async () => {
  const v = await viewOn('R12', { role: 'agents' });
  try {
    await ready(v);
    await post(v, noticeOf('developer', 'developer: Cursor is not logged in.'));
    await v.click(closeOf(v, 0));
    await post(v, noticeOf('developer', 'developer: Cursor is not logged in.'));
    assert.deepEqual(noticeLines(v), [], 'the same words stay closed');
    await post(v, noticeOf('developer', 'developer: a different reason.'));
    assert.deepEqual(noticeLines(v), ['developer: a different reason.'], 'other words show');
    await v.click(closeOf(v, 0));
    await post(v, noticeOf('developer', ''));
    await post(v, noticeOf('developer', 'developer: a third reason.'));
    assert.deepEqual(noticeLines(v), ['developer: a third reason.'], 'after the engine took it back and said it anew with other words, it shows');
  } finally { v.dispose(); }
});

test('8f-b (e) CONTROL: with no click both notice lines stay', async () => {
  const v = await viewOn('R12', { role: 'agents' });
  try {
    await ready(v);
    await post(v, noticeOf('developer', 'developer: one.'));
    await post(v, noticeOf('main', 'main: two.'));
    assert.deepEqual(noticeLines(v), ['developer: one.', 'main: two.']);
    assert.equal(v.$$('.agents-not-loaded-close').length, 2, 'each line has its close button');
  } finally { v.dispose(); }
});
