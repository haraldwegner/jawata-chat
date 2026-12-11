// 28h-z49 (chat half): a short model menu stays a flat list, and a choice named with fast or effort words is shown and sent whole.
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { act, closeDom, viewOn } from './dom.mjs';

after(closeDom);

/** Every intent the page sends, in order. */
function intentsOf(v) {
  const intents = [];
  const deliver = v.port.deliver.bind(v.port);
  v.port.deliver = async (intent) => { intents.push(intent); await deliver(intent); };
  return intents;
}

const choiceNames = (menu) => [...menu.querySelectorAll('[role="option"]')].map(o => o.textContent.replace('✓', '').trim());

/** A principal brain option with the given rows; `groupBy` is set only when the caller gives it. */
function brainOption(rows, { groupBy, currentValue } = {}) {
  return { id: 'principal-brain', name: 'Brain', type: 'select', currentValue: currentValue ?? rows[0].value, options: rows,
    ...(groupBy ? { groupBy } : {}) };
}

test('28h z49: a short list with no groupBy stays flat, with no agent head and every choice as a row', async () => {
  const v = await viewOn('R5', { role: 'chat' });
  try {
    await v.connect();
    await v.settle();
    const rows = [
      { value: 'claude-code|opus', name: 'claude-code · Opus 5.5', agent: 'claude-code' },
      { value: 'cursor|model-0', name: 'cursor · Model 0', agent: 'cursor' },
      { value: 'cursor|model-1', name: 'cursor · Model 1', agent: 'cursor' },
    ];
    await act(async () => { v.port.post({ type: 'configOptionsUpdate', configOptions: [brainOption(rows)] }); });
    await v.click(v.$('.input-toolbar .principal-brain'));
    const menu = v.$('.brain-menu');
    assert.ok(menu, 'the menu opens');
    assert.equal(menu.querySelectorAll('.brain-group-head').length, 0, 'no agent head in a flat list');
    assert.equal(menu.querySelectorAll('.brain-group').length, 0, 'no agent group in a flat list');
    assert.deepEqual(choiceNames(menu), ['claude-code · Opus 5.5', 'cursor · Model 0', 'cursor · Model 1'], 'every choice is a row of its own, with its full name');
  } finally { v.dispose(); }
});

test('28h z49: a list that says groupBy agent but has a choice with no agent stays flat', async () => {
  const v = await viewOn('R5', { role: 'chat' });
  try {
    await v.connect();
    await v.settle();
    const rows = [
      { value: 'claude-code|opus', name: 'claude-code · Opus 5.5', agent: 'claude-code' },
      { value: 'default', name: 'Default (recommended)' },
      { value: 'cursor|model-0', name: 'cursor · Model 0', agent: 'cursor' },
    ];
    await act(async () => { v.port.post({ type: 'configOptionsUpdate', configOptions: [brainOption(rows, { groupBy: 'agent' })] }); });
    await v.click(v.$('.input-toolbar .principal-brain'));
    const menu = v.$('.brain-menu');
    assert.ok(menu, 'the menu opens');
    assert.equal(menu.querySelectorAll('.brain-group-head').length, 0, 'no agent head when a choice names no agent');
    assert.deepEqual(choiceNames(menu), ['claude-code · Opus 5.5', 'Default (recommended)', 'cursor · Model 0'], 'every choice is a row of its own');
  } finally { v.dispose(); }
});

test('28h z49: a choice named with fast and effort words shows its whole name, and a click sends its own value', async () => {
  const v = await viewOn('R5', { role: 'chat' });
  try {
    await v.connect();
    await v.settle();
    const intents = intentsOf(v);
    const rows = [
      { value: 'cursor|grok-4.7-xhigh-fast', name: 'cursor · grok-4.7 · Extra High · Fast', agent: 'cursor' },
      { value: 'cursor|grok-4.7-high', name: 'cursor · grok-4.7 · High', agent: 'cursor' },
      { value: 'claude-code|opus', name: 'claude-code · Opus 5.5', agent: 'claude-code' },
    ];
    await act(async () => { v.port.post({ type: 'configOptionsUpdate', configOptions: [brainOption(rows, { groupBy: 'agent', currentValue: 'claude-code|opus' })] }); });
    await v.click(v.$('.input-toolbar .principal-brain'));
    const menu = v.$('.brain-menu');
    assert.deepEqual(choiceNames(menu), ['Opus 5.5'], 'the running agent is unfolded; cursor is folded');
    await v.click([...menu.querySelectorAll('.brain-group-head')].find(h => h.textContent.includes('cursor')));
    assert.ok(choiceNames(menu).includes('grok-4.7 · Extra High · Fast'), 'the fast and effort name is shown whole: ' + choiceNames(menu).join(' | '));
    await v.click([...menu.querySelectorAll('[role="option"]')].find(o => o.textContent.includes('Extra High · Fast')));
    assert.deepEqual(intents.filter(i => i.type === 'setConfigOption'), [{ type: 'setConfigOption', configId: 'principal-brain', value: 'cursor|grok-4.7-xhigh-fast' }]);
  } finally { v.dispose(); }
});
