// 28h-bugfixes 2e W18 (D13 item 7, row 28hb-250): an agent's failure reaches the person in plain words. His words: "the point is that we
// should get a better answer in our display that just resource exhausted". The engine makes the sentence, because it knows the program
// and the model: who did not answer, what that means, the ways out, and the program's own words. Each display shows what the engine
// says, whole and unchanged: the side panel, the consult, and the card of a failed agent in Agent Control.
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { act, closeDom, viewOn } from './dom.mjs';
import { post, ready } from './agents-shared.mjs';
import { CHAT_CSS } from '../dist/styles.js';

after(closeDom);

const tell = (v, message) => act(async () => { v.port.post(message); });

/** The sentence as the engine makes it for Cursor's "RetriableError: [resource_exhausted] Error" on the model grok-4.7. */
const SENTENCE = 'Cursor-Grok (model grok-4.7) did not answer: its provider turned the request away, which means the model is under high load right now '
  + 'or a usage limit of the account is reached. Try again in a moment, choose another model, or choose another agent for this role on the '
  + 'Seats page. The program\'s own words: "RetriableError: [resource_exhausted] Error".';

const said = { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: SENTENCE } };

test('2e W18: the side panel shows the engine\'s sentence for a failed answer whole: who did not answer, what it means, the ways out and the program\'s own words', async () => {
  const v = await viewOn('R13', { role: 'side' });
  try {
    await v.connect();
    await v.settle();
    await tell(v, { type: 'sideAsked', text: 'does this work?' });
    await tell(v, { type: 'sideUpdate', update: said });
    await tell(v, { type: 'sideEnd', stopReason: 'end_turn' });
    const shown = v.$('.side-thread .side-entries').textContent;
    assert.ok(shown.includes(SENTENCE), 'THE CLAIM: the side panel does not show the sentence as the engine said it: ' + shown);
    assert.ok(!v.$('.side-thread .side-entries .message.error'), 'CONTROL: the sentence is the answer of the turn, not a second error line beside it');
  } finally { v.dispose(); }
});

test('2e W18: the consult panel shows the engine\'s sentence for a failed answer whole', async () => {
  const v = await viewOn('R1', { role: 'consult' });
  try {
    await v.connect();
    await v.settle();
    await tell(v, { type: 'sideAsked', thread: 'consult', text: '/consult the stream' });
    await tell(v, { type: 'sideUpdate', thread: 'consult', update: said });
    await tell(v, { type: 'sideEnd', thread: 'consult', stopReason: 'end_turn' });
    const shown = v.$('.side-panel').textContent;
    assert.ok(shown.includes(SENTENCE), 'THE CLAIM: the consult panel does not show the sentence as the engine said it: ' + shown);
  } finally { v.dispose(); }
});

test('2e W18: the card of a failed agent in Agent Control shows the engine\'s sentence whole, in a line that is not cut', async () => {
  const v = await viewOn('R12', { role: 'agents' });
  try {
    await ready(v);
    await post(v, { sessionUpdate: 'tool_call', toolCallId: 't-failed', title: 'developer', kind: 'execute', status: 'in_progress',
      _meta: { 'jawata/hire': { planId: 'failed', seat: 'developer', seatCommand: '/developer', task: 'a task', brain: 'cursor', model: 'grok-4.7',
        state: 'failed', elapsedMs: 1000, tokens: 0, endedBecause: 'stopped: ' + SENTENCE } } });
    const line = v.$('.hire[data-plan-id="failed"] .hire-ended');
    assert.equal(line?.textContent, 'Ended because: stopped: ' + SENTENCE, 'THE CLAIM: the card does not show the sentence as the engine said it');
    const rule = /\.hire-ended\s*\{([^}]*)\}/.exec(CHAT_CSS)?.[1];
    assert.ok(rule !== undefined, 'CONTROL: the stylesheet has no rule for the line that says why an agent failed');
    assert.ok(!/ellipsis|nowrap/.test(rule), 'the line that says why an agent failed is cut to one line, so the ways out are not read: ' + rule);
  } finally { v.dispose(); }
});
