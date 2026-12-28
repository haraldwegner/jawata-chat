// Level-1 checks and the derive step: a derived session is a real promoted recording plus a declarative
// overlay, validated against the contract's Level-1 types; the manifest lists every derived file.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { checkLevel1, hireViolations, deriveSession, formatSession, parseSession, readSession, isEngineModeOption } from '../dist/index.js';

const sessions = (p) => fileURLToPath(new URL(`../sessions/${p}`, import.meta.url));
const R1 = () => readSession(sessions('R1.jsonl'));

const hire = (over = {}) => ({ planId: 'p1', seat: 'architect', brain: 'claude', model: 'sonnet', state: 'running', elapsedMs: 0, tokens: 0, costUsd: 0, seatCommand: '/refactor', task: 'Review the change.', ...over });
const callWith = (meta) => ({ dir: 'recv', msg: { jsonrpc: '2.0', method: 'session/update', params: { update: { sessionUpdate: 'tool_call', kind: 'execute', toolCallId: 't', _meta: { 'jawata/hire': meta } } } } });

test('real recordings carry no Level-1 field and pass the check', () => {
  assert.deepEqual(checkLevel1(R1()), []);
  assert.deepEqual(checkLevel1(readSession(sessions('R2.jsonl'))), []);
});

test('a hire with a state the contract does not name, or a missing field, is a violation', () => {
  assert.deepEqual(checkLevel1([callWith(hire())]), []);
  assert.deepEqual(checkLevel1([callWith(hire({ state: 'compacting' }))]), []);
  assert.deepEqual(checkLevel1([callWith(hire({ state: 'stalled' }))]), [], 'a hire that shows no sign of life is told as stalled');
  assert.match(checkLevel1([callWith(hire({ state: 'bogus' }))])[0], /state/);
  const { task, ...missing } = hire();
  assert.match(checkLevel1([callWith(missing)])[0], /task/);
  const { costUsd, ...unpriced } = hire();
  assert.deepEqual(checkLevel1([callWith(unpriced)]), [], 'a hire that reports no cost is not wrong')
});

test('a command group outside command, seat, skill, and an unknown jawata method, are violations', () => {
  const cmds = (g) => ({ dir: 'recv', msg: { jsonrpc: '2.0', method: 'session/update', params: { update: { sessionUpdate: 'available_commands_update', availableCommands: [{ name: 'x', _meta: { 'jawata/group': g } }] } } } });
  assert.deepEqual(checkLevel1([cmds('seat')]), []);
  assert.deepEqual(checkLevel1([cmds('command')]), []);
  assert.match(checkLevel1([cmds('utility')])[0], /group/);
  assert.match(checkLevel1([cmds('widget')])[0], /group/);
  assert.match(checkLevel1([{ dir: 'send', msg: { jsonrpc: '2.0', id: 1, method: '_jawata/hire/explode', params: {} } }])[0], /method/);
});

test('the principal-brain option must be a model option', () => {
  const opts = (o) => ({ dir: 'recv', msg: { jsonrpc: '2.0', id: 1, result: { configOptions: [o] } } });
  assert.deepEqual(checkLevel1([opts({ id: 'principal-brain', category: 'model', type: 'select' })]), []);
  assert.match(checkLevel1([opts({ id: 'principal-brain', category: 'mode', type: 'select' })])[0], /category/);
});

test('Level 1 is strict about what it names: unknown hire fields and jawata keys, a wrong kind, missing request params, a wrong option type', () => {
  assert.match(checkLevel1([callWith(hire({ bogus: 1 }))])[0], /bogus/);
  assert.match(checkLevel1([callWith(hire({ elapsedMs: 'soon' }))])[0], /elapsedMs/);
  const meta = (m) => ({ dir: 'recv', msg: { jsonrpc: '2.0', method: 'session/update', params: { update: { sessionUpdate: 'tool_call', _meta: m } } } });
  assert.match(checkLevel1([meta({ 'jawata/zzz': 1 })])[0], /jawata\/zzz/);
  const thinkHire = { dir: 'recv', msg: { jsonrpc: '2.0', method: 'session/update', params: { update: { sessionUpdate: 'tool_call', kind: 'think', _meta: { 'jawata/hire': hire() } } } } };
  assert.match(checkLevel1([thinkHire])[0], /kind/);
  assert.match(checkLevel1([{ dir: 'send', msg: { jsonrpc: '2.0', id: 1, method: '_jawata/hire/stop', params: {} } }])[0], /planId/);
  assert.match(checkLevel1([{ dir: 'recv', msg: { jsonrpc: '2.0', id: 1, result: { configOptions: [{ id: 'principal-brain', category: 'model', type: 'text' }] } } }])[0], /select/);
});

test('the seat choice news is part of Level 1: four strings pass, a missing or extra member is named, another jawata key still fails', () => {
  const news = (m) => ({ dir: 'recv', msg: { jsonrpc: '2.0', method: 'session/update', params: { update: { sessionUpdate: 'session_info_update', _meta: { 'jawata/seatChoice': m } } } } });
  const good = { seat: 'pm', brain: 'claude', model: 'claude-opus-5-5', applies: 'applies from the next hire of this seat' };
  assert.deepEqual(checkLevel1([news(good)]), []);
  const { model: _drop, ...noModel } = good;
  assert.match(checkLevel1([news(noModel)])[0], /seatChoice.*model/);
  assert.match(checkLevel1([news({ ...good, bogus: 'x' })])[0], /seatChoice.*bogus/);
  assert.match(checkLevel1([{ dir: 'recv', msg: { jsonrpc: '2.0', method: 'session/update', params: { update: { sessionUpdate: 'session_info_update', _meta: { 'jawata/other': 1 } } } } }])[0], /jawata\/other/);
});

test('the replies to a stop and to a transcript request are checked', () => {
  const pair = (method, result) => [
    { dir: 'send', msg: { jsonrpc: '2.0', id: 7, method, params: { planId: 'p' } } },
    { dir: 'recv', msg: { jsonrpc: '2.0', id: 7, result } },
  ];
  assert.deepEqual(checkLevel1(pair('_jawata/hire/stop', { ok: true })), []);
  assert.match(checkLevel1(pair('_jawata/hire/stop', { done: 1 }))[0], /ok/);
  assert.deepEqual(checkLevel1(pair('_jawata/hire/transcript', { planId: 'p', turns: [{ role: 'user', text: 'x' }] })), []);
  assert.match(checkLevel1(pair('_jawata/hire/transcript', { planId: 'p', turns: [{ role: 'robot', text: 'x' }] }))[0], /role/);
});

test('a transcript turn of role tool passes the check, and a turn of any other role names all three roles', () => {
  const transcript = (turns) => [
    { dir: 'send', msg: { jsonrpc: '2.0', id: 7, method: '_jawata/hire/transcript', params: { planId: 'p' } } },
    { dir: 'recv', msg: { jsonrpc: '2.0', id: 7, result: { planId: 'p', turns } } },
  ];
  assert.deepEqual(checkLevel1(transcript([{ role: 'tool', text: 'x' }])), [], 'a tool turn is one the engine sends');
  const bad = checkLevel1(transcript([{ role: 'robot', text: 'x' }]));
  assert.match(bad[0], /role/);
  assert.match(bad[0], /tool/, 'the message names the tool role');
});

test('a transcript turn may carry from, status, diff and output, each checked only when present', () => {
  const turnOf = (over) => [
    { dir: 'send', msg: { jsonrpc: '2.0', id: 7, method: '_jawata/hire/transcript', params: { planId: 'p' } } },
    { dir: 'recv', msg: { jsonrpc: '2.0', id: 7, result: { planId: 'p', turns: [{ role: 'tool', text: 'x', ...over }] } } },
  ];
  const full = { from: 'engine', status: 'completed', diff: { path: 'a.ts', oldText: 'a', newText: 'b' }, output: 'ok' };
  assert.deepEqual(checkLevel1(turnOf(full)), [], 'a full turn passes');
  assert.deepEqual(checkLevel1(turnOf({ diff: { path: 'a.ts', oldText: null, newText: 'b' } })), [], 'oldText may be null');
  assert.match(checkLevel1(turnOf({ status: 'bogus' }))[0], /status/);
  assert.match(checkLevel1(turnOf({ diff: { path: 'a.ts', oldText: 'a' } }))[0], /diff/);
  assert.match(checkLevel1(turnOf({ output: 5 }))[0], /output/);
  assert.deepEqual(checkLevel1(turnOf({})), [], 'a turn with none of the optional members passes');
});

test('an overlay set merges into a base line; the base is not touched', () => {
  const base = R1();
  const before = JSON.stringify(base);
  const out = deriveSession(base, [{ op: 'set', at: 0, path: ['msg', 'params'], value: { extra: 1 } }]);
  assert.equal(out[0].msg.params.extra, 1);
  assert.equal(out[0].msg.params.protocolVersion, 1, 'merged, not replaced');
  assert.equal(JSON.stringify(base), before);
});

test('a derivation that breaks a Level-1 rule is refused, naming the violation', () => {
  const i = R1().findIndex((l) => l.msg.params?.update?.sessionUpdate === 'agent_message_chunk');
  assert.throws(() => deriveSession(R1(), [{ op: 'set', at: i, path: ['msg', 'params', 'update', '_meta'], value: { 'jawata/hire': hire({ state: 'bogus' }) } }]), /state/);
});

test('commandGroups tags every advertised command by name, with a default group', () => {
  const out = deriveSession(R1(), [{ op: 'commandGroups', seat: ['compact'], command: ['config'], default: 'skill' }]);
  const cmds = out.flatMap((l) => l.msg.params?.update?.availableCommands ?? []);
  assert.ok(cmds.length > 0);
  assert.ok(cmds.every((c) => ['command', 'seat', 'skill'].includes(c._meta['jawata/group'])));
  assert.equal(cmds.find((c) => c.name === 'compact')._meta['jawata/group'], 'seat');
  assert.equal(cmds.find((c) => c.name === 'config')._meta['jawata/group'], 'command');
});

test('seatModels makes one model option per seat and points a recorded change at the chosen seat', () => {
  const base = parseSession([
    JSON.stringify({ dir: 'recv', msg: { jsonrpc: '2.0', id: 1, result: { sessionId: 's', configOptions: [{ id: 'model', category: 'model', type: 'select', currentValue: 'a', options: [] }, { id: 'mode', category: 'mode', type: 'select' }] } } }),
    JSON.stringify({ dir: 'send', msg: { jsonrpc: '2.0', id: 2, method: 'session/set_config_option', params: { sessionId: 's', configId: 'model', value: 'b' } } }),
  ].join('\n'));
  const out = deriveSession(base, [{ op: 'principalBrain' }]);
  const ids = out[0].msg.result.configOptions.map((o) => o.id);
  assert.deepEqual(ids, ['principal-brain', 'mode']);
  assert.equal(out[1].msg.params.configId, 'principal-brain');
});

test('mode adds the single/team option, points the recorded change at it and shows the new value in the answer', () => {
  const opts = () => [{ id: 'model', category: 'model', type: 'select', currentValue: 'a', options: [] }];
  const base = parseSession([
    JSON.stringify({ dir: 'recv', msg: { jsonrpc: '2.0', id: 1, result: { sessionId: 's', configOptions: opts() } } }),
    JSON.stringify({ dir: 'send', msg: { jsonrpc: '2.0', id: 2, method: 'session/set_config_option', params: { sessionId: 's', configId: 'model', value: 'b' } } }),
    JSON.stringify({ dir: 'recv', msg: { jsonrpc: '2.0', id: 2, result: { configOptions: opts() } } }),
  ].join('\n'));
  const out = deriveSession(base, [{ op: 'mode', select: 'team' }]);
  const before = out[0].msg.result.configOptions.find((o) => o.id === 'mode');
  assert.equal(before.type, 'select');
  assert.equal(before.currentValue, 'single');
  assert.deepEqual(before.options.map((c) => c.value), ['team', 'single']);
  assert.equal(out[1].msg.params.configId, 'mode');
  assert.equal(out[1].msg.params.value, 'team');
  assert.equal(out[2].msg.result.configOptions.find((o) => o.id === 'mode').currentValue, 'team', 'the answer to the change shows the new value');
});

test('Level 1 refuses a mode option that is not a team/single select holding one of its own values', () => {
  const line = (o) => ({ dir: 'recv', msg: { jsonrpc: '2.0', id: 1, result: { configOptions: [o] } } });
  const good = { id: 'mode', name: 'Mode', type: 'select', currentValue: 'single', options: [{ value: 'team', name: 'Team' }, { value: 'single', name: 'Single' }] };
  assert.deepEqual(checkLevel1([line(good)]), []);
  assert.match(checkLevel1([line({ ...good, type: 'boolean' })])[0], /mode.*type/);
  assert.match(checkLevel1([line({ ...good, currentValue: 'maybe' })])[0], /mode.*currentValue/);
  assert.match(checkLevel1([line({ ...good, options: [{ value: 'team', name: 'Team' }] })])[0], /mode.*values/, 'values missing single are refused');
  assert.match(checkLevel1([line({ ...good, options: [{ value: 'single', name: 'Single' }, { value: 'team', name: 'Team' }] })])[0], /mode.*values/, 'values in the wrong order are refused');
});

test('a recording whose answer carries both an autonomy row and a mode row passes Level 1, and one with no mode option passes', () => {
  const autonomy = { id: 'autonomy', name: 'Autocontinue', type: 'select', currentValue: 'off', options: [{ value: 'off', name: 'Off' }, { value: 'on', name: 'On' }] };
  const mode = { id: 'mode', name: 'Mode', type: 'select', currentValue: 'single', options: [{ value: 'team', name: 'Team' }, { value: 'single', name: 'Single' }] };
  const answer = (...options) => ({ dir: 'recv', msg: { jsonrpc: '2.0', id: 1, result: { configOptions: options } } });
  assert.deepEqual(checkLevel1([answer(autonomy, mode)]), []);
  assert.deepEqual(checkLevel1([answer({ id: 'model', category: 'model', type: 'select', currentValue: 'a', options: [] })]), []);
});

test("Claude's permission mode alone passes Level 1: a mode option offering default, acceptEdits, plan, auto and bypassPermissions is not the engine's and is not checked", () => {
  const permission = { id: 'mode', name: 'Mode', type: 'select', currentValue: 'default', options: ['default', 'acceptEdits', 'plan', 'auto', 'bypassPermissions'].map((v) => ({ value: v, name: v })) };
  assert.deepEqual(checkLevel1([{ dir: 'recv', msg: { jsonrpc: '2.0', id: 1, result: { configOptions: [permission] } } }]), []);
});

test("a derived mode op replaces a base mode option that Claude carries: the derived answer holds one mode option, the engine's, single before and team after", () => {
  const permission = { id: 'mode', name: 'Mode', type: 'select', currentValue: 'default', options: ['default', 'acceptEdits', 'plan', 'auto', 'bypassPermissions'].map((v) => ({ value: v, name: v })) };
  const opts = () => [{ id: 'model', category: 'model', type: 'select', currentValue: 'a', options: [] }, permission];
  const base = parseSession([
    JSON.stringify({ dir: 'recv', msg: { jsonrpc: '2.0', id: 1, result: { sessionId: 's', configOptions: opts() } } }),
    JSON.stringify({ dir: 'send', msg: { jsonrpc: '2.0', id: 2, method: 'session/set_config_option', params: { sessionId: 's', configId: 'model', value: 'b' } } }),
    JSON.stringify({ dir: 'recv', msg: { jsonrpc: '2.0', id: 2, result: { configOptions: opts() } } }),
  ].join('\n'));
  const out = deriveSession(base, [{ op: 'mode', select: 'team' }]);
  const first = out[0].msg.result.configOptions.filter((o) => o.id === 'mode');
  assert.equal(first.length, 1, 'one mode option, not two');
  assert.deepEqual(first[0].options.map((c) => c.value), ['team', 'single'], 'the engine\'s values');
  assert.equal(first[0].currentValue, 'single', 'single before the change');
  assert.equal(out[2].msg.result.configOptions.find((o) => o.id === 'mode').currentValue, 'team', 'team after the change');
});

test('isEngineModeOption is true for the engine\'s mode entry and false for Claude\'s permission mode, an autonomy select, a boolean mode, and null or undefined', () => {
  const engine = { id: 'mode', name: 'Mode', type: 'select', currentValue: 'single', options: [{ value: 'team', name: 'Team' }, { value: 'single', name: 'Single' }] };
  const permission = { id: 'mode', name: 'Mode', type: 'select', currentValue: 'default', options: ['default', 'acceptEdits', 'plan', 'auto', 'bypassPermissions'].map((v) => ({ value: v, name: v })) };
  assert.equal(isEngineModeOption(engine), true);
  assert.equal(isEngineModeOption(permission), false);
  assert.equal(isEngineModeOption({ id: 'autonomy', type: 'select', currentValue: 'off', options: [{ value: 'off', name: 'Off' }, { value: 'on', name: 'On' }] }), false);
  assert.equal(isEngineModeOption({ ...engine, type: 'boolean' }), false);
  assert.equal(isEngineModeOption(null), false);
  assert.equal(isEngineModeOption(undefined), false);
});

test('insertAfter adds lines after a base line, by base index', () => {
  const extra = { dir: 'send', msg: { jsonrpc: '2.0', id: 99, method: '_jawata/hire/stop', params: { planId: 'p' } } };
  const out = deriveSession(R1(), [{ op: 'insertAfter', at: 1, lines: [extra] }]);
  assert.equal(out.length, R1().length + 1);
  assert.equal(out[2].msg.method, '_jawata/hire/stop');
});

test('every derived file equals its derivation, and the manifest lists exactly the derived files with their overlay hashes', () => {
  const manifest = JSON.parse(readFileSync(sessions('derived.json'), 'utf8'));
  const overlays = readdirSync(sessions('overlays')).filter((f) => f.endsWith('.json')).map((f) => f.replace(/\.json$/, '.jsonl')).sort();
  assert.deepEqual(Object.keys(manifest).sort(), overlays, 'the manifest and the overlays name the same files');
  assert.deepEqual(overlays, ['R10.jsonl', 'R12.jsonl', 'R4.jsonl', 'R9.jsonl'], 'the derived sessions are exactly these four (R11 is a live recording of the engine since D1a-2, and R3, R5 and R13 since 2d-chat-2, not derived): a new one is a decision, not an accident');
  assert.ok(overlays.length > 0);
  for (const [file, entry] of Object.entries(manifest)) {
    const overlayText = readFileSync(sessions(entry.overlay), 'utf8');
    assert.equal(createHash('sha256').update(overlayText).digest('hex'), entry.overlaySha256, `${file}: overlay hash`);
    const overlay = JSON.parse(overlayText);
    assert.equal(entry.source, overlay.base);
    const derived = formatSession(deriveSession(readSession(sessions(overlay.base)), overlay.ops));
    assert.equal(readFileSync(sessions(file), 'utf8'), derived, `${file} is its derivation`);
  }
});

test('the sessions README marks every derived file SHAPE ONLY', () => {
  const readme = readFileSync(sessions('README.md'), 'utf8');
  for (const file of Object.keys(JSON.parse(readFileSync(sessions('derived.json'), 'utf8')))) {
    const row = readme.split('\n').find((l) => l.startsWith(`| ${file} `));
    assert.ok(row, `${file} has a row`);
    assert.match(row, /SHAPE ONLY/, `${file} is marked`);
  }
});

test('28h S24 (D55): a hire may carry a name, a card without one is accepted, and a name that is not a string is refused', () => {
  const base = { planId: 'p', seat: 'pm', brain: 'b', model: 'm', state: 'running', elapsedMs: 1, tokens: 1, seatCommand: '/pm', task: 't' };
  assert.deepEqual(hireViolations({ ...base, name: 'Claudia' }), [], 'name is a field of the contract');
  assert.deepEqual(hireViolations(base), [], 'an older engine sends no name, and that is accepted');
  assert.ok(hireViolations({ ...base, name: 5 }).some((v) => /name is not a string/.test(v)));
});

test('a hire needs its seat command and its task, may leave out its cost and its parent, and a brain request needs a brain and a model', () => {
  const full = { planId: 'p', seat: 's', brain: 'b', model: 'm', state: 'running', elapsedMs: 1, tokens: 1, seatCommand: '/s', task: 't' };
  assert.deepEqual(hireViolations(full), [], 'cost and parent are optional');
  assert.ok(hireViolations({ ...full, task: undefined }).some((v) => /task is missing/.test(v)));
  assert.ok(hireViolations({ ...full, seatCommand: undefined }).some((v) => /seatCommand is missing/.test(v)));
  assert.ok(hireViolations({ ...full, model: undefined }).some((v) => /model is missing/.test(v)), 'which model ran a hire is required, not optional');
  assert.ok(hireViolations({ ...full, costUsd: 'free' }).some((v) => /costUsd is not a number/.test(v)));
  assert.deepEqual(hireViolations({ ...full, enginePlan: 'plan-1' }), [], 'the engine plan id is a field of the contract, and optional');
  assert.ok(hireViolations({ ...full, enginePlan: 5 }).some((v) => /enginePlan is not a string/.test(v)));
  const ask = (params) => [{ dir: 'send', msg: { jsonrpc: '2.0', id: 1, method: '_jawata/hire/brain', params } }];
  assert.ok(checkLevel1(ask({ planId: 'p', brain: 'b' })).some((v) => /needs a brain and a model/.test(v)));
  assert.deepEqual(checkLevel1(ask({ planId: 'p', brain: 'b', model: 'm' })), []);
  const answered = [...ask({ planId: 'p', brain: 'b', model: 'm' }), { dir: 'recv', msg: { jsonrpc: '2.0', id: 1, result: { ok: true } } }];
  assert.ok(checkLevel1(answered).some((v) => /brain reply: hire: planId is missing/.test(v)), 'the answer is the hire as it now is')
});

test('side: a base that opens no session gives the second session nothing to sit beside, and is refused', () => {
  const base = [{ dir: 'send', msg: { jsonrpc: '2.0', id: 0, method: 'initialize', params: { protocolVersion: 1 } } }];
  assert.throws(() => deriveSession(base, [{ op: 'side', question: 'q', answer: 'a' }]), /opens no session/);
});

const permissionRequest = (meta) => ({ dir: 'recv', msg: { jsonrpc: '2.0', id: 1, method: 'session/request_permission', params: { sessionId: 's', ...(meta === undefined ? {} : { _meta: meta }) } } });

test('a proposal marker on a permission request with a planId and a seat, both strings, passes Level 1', () => {
  assert.deepEqual(checkLevel1([permissionRequest({ 'jawata/proposal': { planId: 'p1', seat: 'developer' } })]), []);
});

test('a proposal marker without a seat is a violation naming proposal and seat', () => {
  assert.match(checkLevel1([permissionRequest({ 'jawata/proposal': { planId: 'p1' } })])[0], /proposal.*seat/);
});

test('a proposal marker with an extra member is a violation naming proposal and the member', () => {
  assert.match(checkLevel1([permissionRequest({ 'jawata/proposal': { planId: 'p1', seat: 'developer', bogus: 'x' } })])[0], /proposal.*bogus/);
});

test('another jawata key in the _meta of a permission request is a violation naming the key', () => {
  assert.match(checkLevel1([permissionRequest({ 'jawata/other': 1 })])[0], /jawata\/other/);
});

test('a permission request with no _meta passes Level 1', () => {
  assert.deepEqual(checkLevel1([permissionRequest(undefined)]), []);
});
