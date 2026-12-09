// The Agent Control panel on R12 (a pm, a chief engineer under it, a dev under that; the dev and then the chief engineer end; a list of
// brains and the pm's brain replaced): the tree and the team. What one agent's row shows is in agents-row.test.mjs. R12 is derived (shape
// only). The hire updates posted here are R12's own, in its order.
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { act, closeDom, viewOn } from './dom.mjs';
import { hireUpdates, title, rowsOf, shape, post, intentsOf, ready } from './agents-shared.mjs';

after(closeDom);

test('R12: the panel is there with no agent, and says none works', async () => {
  const v = await viewOn('R12', { role: 'agents' });
  try {
    await v.connect();
    await v.settle();
    assert.equal(title(v), '0 agents working');
    assert.equal(rowsOf(v).length, 0, 'no hired agent is listed');
    assert.match(v.$('.hire.principal').textContent, /waiting for you/, 'between turns the principal stands there, so its brain can be changed');
  } finally { v.dispose(); }
});

test('R12: the working agents stand as a tree, the pm at the root; the agents of the latest team stay shown after they end (Stage 27 (u)), and the count says how many ended', async () => {
  const v = await viewOn('R12', { role: 'agents' });
  try {
    await ready(v);
    const seen = [];
    for (const update of hireUpdates) { await post(v, update); seen.push({ title: title(v), shape: shape(v).join(' ') }); }
    assert.ok(seen.some(s => s.shape === '2:pm 3:chief-engineer 4:dev'), 'three levels at once');
    assert.ok(seen.some(s => s.title === '3 agents working'));
    assert.equal(seen.at(-1).shape, '2:pm 2:chief-engineer 2:dev', 'at the end only the pm works, and the chief engineer and the dev that ended stay on the page, being of the latest team (28h-bugfixes C2: they stand in Done (this run), flat, not in Hires)');
    assert.equal(seen.at(-1).title, '2 agents working · 2 finished', 'the pm and the principal');
    // 28h-bugfixes D4: a level is indented inside the card's grid, so the principal stands at the panel's edge
    assert.equal(v.$('.hire[data-depth="0"]').style.paddingLeft, '0px');
    const all = seen.find(s => s.shape === '2:pm 3:chief-engineer 4:dev');
    assert.ok(all);
  } finally { v.dispose(); }
});

test('28h S24 (D55): a hire that carries a name shows it beside its role, as `Claudia · pm`, and one without a name shows the role alone', async () => {
  const v = await viewOn('R12', { role: 'agents' });
  try {
    await ready(v);
    const first = structuredClone(hireUpdates.find(u => u.sessionUpdate === 'tool_call' && u._meta['jawata/hire'].planId === 'p-pm'));
    await post(v, first);
    const label = () => v.$('.hire[data-plan-id="p-pm"] .hire-seat').textContent.replace(/\s+/g, ' ').trim();
    assert.equal(label(), 'pm (/pm)', 'no name: the role alone');
    first._meta['jawata/hire'].name = 'Claudia';
    await post(v, { ...first, sessionUpdate: 'tool_call_update' });
    assert.equal(label(), 'Claudia · pm (/pm)');
  } finally { v.dispose(); }
});

test('R12: Stop is on every working agent and asks for that agent by plan, and for no other', async () => {
  const v = await viewOn('R12', { role: 'agents' });
  try {
    await ready(v);
    const intents = await intentsOf(v);
    const upTo = hireUpdates.findIndex(u => u.sessionUpdate === 'tool_call' && u._meta['jawata/hire'].planId === 'p-dev') + 1;
    for (const update of hireUpdates.slice(0, upTo)) { await post(v, update); }
    assert.equal(v.$$('.hire-stop').length, 3);
    // 28h-bugfixes H9: the chief engineer has a developer working under it, so its Stop asks twice; one click stops nothing
    await v.click(v.$('.hire[data-plan-id="p-ce"] .hire-stop'));
    assert.deepEqual(intents.filter(i => i.type === 'stopHire'), [], 'THE CLAIM: one click on a card with agents under it stopped them');
    assert.equal(v.$('.hire[data-plan-id="p-ce"] .hire-stop').textContent, 'Stop 2 agents?', 'the armed Stop names how many it ends');
    await v.click(v.$('.hire[data-plan-id="p-ce"] .hire-stop'));
    assert.deepEqual(intents.filter(i => i.type === 'stopHire'), [{ type: 'stopHire', planId: 'p-ce' }]);
    // CONTROL: the developer has nothing under it, and one click stops it
    await v.click(v.$('.hire[data-plan-id="p-dev"] .hire-stop'));
    assert.deepEqual(intents.filter(i => i.type === 'stopHire').at(-1), { type: 'stopHire', planId: 'p-dev' }, 'a card with nothing under it asked twice');
    assert.equal(rowsOf(v).length, 3, 'the rows stay until the agent says otherwise');
  } finally { v.dispose(); }
});

test('two sprints: each pm stands at the root with its own agents under it, in the order they began; a failed agent of the latest team stays a row under its parent', async () => {
  const v = await viewOn('R12', { role: 'agents' });
  try {
    await ready(v);
    const hire = (planId, seat, state, parentPlanId) => ({ sessionUpdate: 'tool_call', toolCallId: 't-' + planId, title: seat, kind: 'execute', status: 'in_progress',
      _meta: { 'jawata/hire': { planId, seat, seatCommand: '/' + seat, task: 'task of ' + planId, brain: 'claude', model: 'sonnet', state, elapsedMs: 1000, tokens: 10, ...(parentPlanId ? { parentPlanId } : {}) } } });
    for (const h of [hire('pm1', 'pm', 'running'), hire('ce1', 'chief-engineer', 'running', 'pm1'), hire('pm2', 'pm', 'running'), hire('ce2', 'chief-engineer', 'running', 'pm2'),
      hire('dev2', 'dev', 'running', 'ce2'), hire('dev1', 'dev', 'running', 'ce1'), hire('bad', 'dev', 'failed', 'ce1')]) { await post(v, h); }
    assert.deepEqual(shape(v), ['2:pm', '3:chief-engineer', '4:dev', '4:dev', '2:pm', '3:chief-engineer', '4:dev']);
    assert.deepEqual(rowsOf(v).map(r => r.getAttribute('data-plan-id')), ['pm1', 'ce1', 'dev1', 'bad', 'pm2', 'ce2', 'dev2'], 'each under its own parent, the failed one among them');
    assert.equal(title(v), '7 agents working · 1 finished');
  } finally { v.dispose(); }
});

test('28h z17: the hires stand under the principal in a folded line of their own, "Hires (N)", at the third level; the pm at the root of the team, its agents one step further', async () => {
  const v = await viewOn('R12', { role: 'agents' });
  try {
    await ready(v);
    assert.equal(v.$('details.agents-hires') === null, true, 'control: with no hire there is no Hires line');
    const hire = (planId, seat, parent) => ({ sessionUpdate: 'tool_call', toolCallId: 't-' + planId, title: seat, kind: 'execute', status: 'in_progress',
      _meta: { 'jawata/hire': { planId, seat, seatCommand: '/' + seat, task: 'task of ' + planId, brain: 'claude', model: 'sonnet', state: 'running', elapsedMs: 1000, tokens: 10, ...(parent ? { parentPlanId: parent } : {}) } } });
    await post(v, hire('p-pm', 'pm'));
    await post(v, hire('p-dev', 'developer', 'p-pm'));
    const fold = v.$('details.agents-hires');
    assert.equal(fold?.querySelector('summary').textContent, 'Hires (2)', 'one line that says how many');
    assert.equal(fold?.open, true, 'open while an agent works');
    assert.deepEqual([...fold.querySelectorAll('.hire[data-plan-id]')].map(r => `${r.getAttribute('data-depth')}:${r.getAttribute('data-plan-id')}`), ['2:p-pm', '3:p-dev'], 'the hires are inside it, the pm at the third level');
    assert.equal(v.$('.hire.principal').getAttribute('data-depth'), '0', 'the principal is the root');
  } finally { v.dispose(); }
});

test('28h z17: an agent row and its brief cannot be taken for each other: the brief is labelled "Brief" and the agent\'s own row is not', async () => {
  const v = await viewOn('R12', { role: 'agents' });
  try {
    await ready(v);
    await post(v, { sessionUpdate: 'tool_call', toolCallId: 't-b', title: 'pm', kind: 'execute', status: 'in_progress',
      _meta: { 'jawata/hire': { planId: 'p-b', seat: 'pm', seatCommand: '/pm', task: 'Check the jawata version\nand dogfood', brain: 'claude', model: 'sonnet', state: 'running', elapsedMs: 1000, tokens: 0 } } });
    const row = v.$('.hire[data-plan-id="p-b"]');
    assert.equal(row.querySelector('.hire-task .hire-brief-label')?.textContent, 'Brief:', 'the brief says what it is');
    assert.equal(row.querySelector('.hire-row .hire-brief-label'), null, 'control: the agent\'s own row is not labelled a brief');
  } finally { v.dispose(); }
});

test('28h z36: the principal\'s latest turn is one closed fold of its calls and no log of earlier calls exists', async () => {
  const v = await viewOn('R12', { role: 'agents' });
  try {
    await ready(v);
    for (let turn = 0; turn < 3; turn++) {
      for (let i = 0; i < 50; i++) { await post(v, { sessionUpdate: 'tool_call', toolCallId: `c-${turn}-${i}`, title: 'Read', kind: 'read', status: 'completed' }); }
      await act(async () => { v.port.post({ type: 'promptStart' }); });
    }
    await post(v, { sessionUpdate: 'tool_call', toolCallId: 'c-last', title: 'Read', kind: 'read', status: 'completed' });
    assert.ok(!v.$('.principal-calls-earlier'), 'no earlier-calls fold');
    assert.doesNotMatch(v.$('.principal-calls').textContent, /Earlier:/, 'and no word of earlier calls');
    assert.equal(v.$$('details.principal-calls-latest').length, 1, 'one fold of the latest turn');
    const latest = v.$('details.principal-calls-latest');
    assert.equal(latest.open, false, 'closed by default');
    assert.equal(latest.querySelector('summary').textContent, '1 tool call');
    latest.open = true;
    await v.settle(() => latest.querySelectorAll('.tool-call-inline').length > 0);
    assert.equal(latest.querySelectorAll('.tool-call-inline').length, 1, 'opened, it holds the one call');
  } finally { v.dispose(); }
});

test('28h z64: a hire the engine refused ends as a row that says why it was refused, and its brain cannot be chosen (live: Antigravity as principal asked for the test manager)', async () => {
  const v = await viewOn('R12', { role: 'agents' });
  try {
    await ready(v);
    const card = structuredClone(hireUpdates.find(u => u.sessionUpdate === 'tool_call' && u._meta['jawata/hire'].planId === 'p-pm'));
    card._meta['jawata/hire'].state = 'refused';
    card._meta['jawata/hire'].refusal = 'only the pm that opened a plan can hire the test-manager; ask the pm to run the package';
    await post(v, card);
    // 28h z42: a hire that never ran is no row of the live tree; it stands under "1 hire never started", which opens to it.
    await v.click(v.$('details.agents-attempts > summary'));
    await v.settle(() => v.$('.hire[data-plan-id="p-pm"]'));
    const row = () => v.$('.hire[data-plan-id="p-pm"]');
    assert.equal(row().querySelector('.hire-state').textContent, 'refused');
    assert.match(row().querySelector('.hire-refusal').textContent, /only the pm that opened a plan can hire the test-manager/, 'the person reads why, in the engine\'s words');
    assert.equal(row().querySelector('.brain-btn'), null, 'a hire that never ran has no brain to choose');
    assert.equal(row().querySelector('.hire-stop'), null, 'and nothing to stop');
    assert.match(row().querySelector('.hire-state').getAttribute('title'), /refused/i, 'the state word explains itself');
  } finally { v.dispose(); }
});

test('z92 a hire another hire issued is a hire and no call of the principal: the principal\'s calls name the hire its own call started', async () => {
  const v = await viewOn('R12', { role: 'agents' });
  try {
    await ready(v);
    const card = (planId, seat, state, parentPlanId) => ({ planId, seat, seatCommand: '/' + seat, task: 'task of ' + planId, brain: 'claude', model: 'sonnet', state, elapsedMs: 1000, tokens: 10, ...(parentPlanId ? { parentPlanId } : {}) });
    await post(v, { sessionUpdate: 'tool_call', toolCallId: 't-A', title: 'Oskar · pm — running', status: 'in_progress', kind: 'execute', _meta: { 'jawata/hire': card('p-A', 'pm', 'running') } });
    await act(async () => { v.port.post({ type: 'promptStart' }); });
    await post(v, { sessionUpdate: 'tool_call', toolCallId: 'p-B', title: 'Greta · test-manager — running', status: 'in_progress', kind: 'execute', _meta: { 'jawata/hire': card('p-B', 'test-manager', 'running', 'p-A') } });
    const latest = v.$('details.principal-calls-latest');
    assert.equal(latest.querySelector('summary').textContent, '1 tool call');
    latest.open = true;
    await v.settle(() => latest.querySelectorAll('.tool-call-inline').length > 0);
    const titles = () => [...v.$('details.principal-calls-latest').querySelectorAll('.tool-call-inline .tc-title')].map(e => e.textContent);
    assert.deepEqual(titles(), ['Oskar · pm — running']);
    assert.doesNotMatch(titles().join(' '), /Greta/);
    await post(v, { sessionUpdate: 'tool_call_update', toolCallId: 't-A', title: 'Oskar · pm — running', status: 'completed', _meta: { 'jawata/hire': card('p-A', 'pm', 'done') } });
    assert.deepEqual(titles(), ['Oskar · pm — running'], 'still the call main made, and not the grandchild\'s');
    assert.ok(v.$('.hire[data-plan-id="p-A"]') && v.$('.hire[data-plan-id="p-B"]'), 'the Hires list holds both');
  } finally { v.dispose(); }
});

test('28h-bugfixes 1a M4: the principal row has Stop all, which asks to stop every agent', async () => {
  const v = await viewOn('R12', { role: 'agents' });
  try {
    await ready(v);
    const intents = await intentsOf(v);
    for (const update of hireUpdates.slice(0, hireUpdates.findIndex(u => u.sessionUpdate === 'tool_call' && u._meta['jawata/hire'].planId === 'p-dev') + 1)) { await post(v, update); }
    const button = () => v.$('.principal .hire-stop-all');
    assert.ok(button(), 'no Stop all on the principal row');
    assert.match(button().getAttribute('title'), /every agent/);
    assert.match(button().textContent, /^Stop all \(\d+\)$/, 'idle, the button names how many agents it would stop');
    // 28h-bugfixes H9 (F24, his words: "The stop all button should get a confirmation pop up or be red or so"; his choice: inline two-step)
    await v.click(button());
    assert.deepEqual(intents.filter(i => i.type === 'stopAll'), [], 'THE CLAIM: one click stopped every agent');
    assert.match(button().textContent, /^Stop \d+ agents?\?$/, 'one click arms it and asks');
    assert.ok(button().classList.contains('armed'), 'the armed button is not marked');
    await v.click(button());
    assert.deepEqual(intents.filter(i => i.type === 'stopAll'), [{ type: 'stopAll' }], 'the second click did not stop all');
  } finally { v.dispose(); }
});

test('28hb-139: Stop all counts the principal while it works, and is not shown while nothing works', async () => {
  // his words 2026-12-08: "it says Stop all(0). If you are working I could stop you there as well"
  const v = await viewOn('R12', { role: 'agents' });
  try {
    await v.connect();
    await v.settle();
    const card = (planId, state) => ({ sessionUpdate: 'tool_call', toolCallId: 't-' + planId, title: 'dev', kind: 'execute', status: 'completed',
      _meta: { 'jawata/hire': { planId, seat: 'developer', seatCommand: '/developer', task: 'task', brain: 'claude', model: 'sonnet', state, elapsedMs: 1000, tokens: 10 } } });
    const label = () => v.$('.principal .hire-stop-all')?.textContent ?? 'not shown';
    await act(async () => { v.port.post({ type: 'promptStart' }); });
    await post(v, card('p-ended', 'done'));
    assert.equal(label(), 'Stop all (1)', 'the principal at work is not counted');
    await post(v, card('p-working', 'running'));
    assert.equal(label(), 'Stop all (2)', 'the principal and a working hire are not both counted');
    await act(async () => { v.port.post({ type: 'promptEnd', stopReason: 'end_turn' }); });
    assert.equal(label(), 'Stop all (1)', 'the working hire alone is not counted');
    await act(async () => { v.port.post({ type: 'hireChanged', hire: { ...card('p-working', 'done')._meta['jawata/hire'] } }); });
    assert.equal(label(), 'not shown', 'Stop all is shown while nothing works');
  } finally { v.dispose(); }
});

test('28h-bugfixes H9 (F24): an armed Stop all falls back to idle after a few seconds, and stops nothing', async () => {
  const v = await viewOn('R12', { role: 'agents' });
  try {
    await ready(v);
    const intents = await intentsOf(v);
    for (const update of hireUpdates.slice(0, hireUpdates.findIndex(u => u.sessionUpdate === 'tool_call' && u._meta['jawata/hire'].planId === 'p-dev') + 1)) { await post(v, update); }
    await v.click(v.$('.principal .hire-stop-all'));
    assert.ok(v.$('.principal .hire-stop-all').classList.contains('armed'), 'PROOF OF LIFE: the first click armed it');
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 3_300)); });
    assert.ok(!v.$('.principal .hire-stop-all').classList.contains('armed'), 'the armed state did not time out');
    assert.match(v.$('.principal .hire-stop-all').textContent, /^Stop all \(\d+\)$/);
    assert.deepEqual(intents.filter(i => i.type === 'stopAll'), [], 'the timeout stopped agents');
  } finally { v.dispose(); }
});
