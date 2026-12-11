// 28hb-2c I2: callSignal changes exactly when a call of a hire arrives, and not on the seconds the card counts.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { callSignal } from '../dist/view-state.js';

const hire = (extra = {}) => ({ planId: 'p-1', seat: 'developer', seatCommand: '/developer', task: 'Edit Foo', brain: 'claude', model: 'sonnet',
  state: 'running', elapsedMs: 1000, tokens: 0, ...extra });

test('(a) callSignal differs after a call is appended, after an answer is appended, and after facts.currentCall changes', () => {
  const base = hire({ calls: ['run_tests FirstTest'], answers: [] });
  const s0 = callSignal(base);
  const withCall = hire({ calls: ['run_tests FirstTest', 'search_symbols HireRegistry'], answers: [] });
  assert.notEqual(callSignal(withCall), s0, 'a call appended changes the signal');
  const withAnswer = hire({ calls: ['run_tests FirstTest'], answers: [{ tool: 'run_tests', answer: '{"summary":{"total":13,"failed":0}}', callIndex: 0 }] });
  assert.notEqual(callSignal(withAnswer), s0, 'an answer appended changes the signal');
  const withCurrent = hire({ calls: ['run_tests FirstTest'], answers: [], facts: { state: 'working', sinceSeconds: 5, currentCall: 'run_tests LeadLoopTest' } });
  const withCurrentOld = hire({ calls: ['run_tests FirstTest'], answers: [], facts: { state: 'working', sinceSeconds: 5, currentCall: 'run_tests FirstTest' } });
  assert.notEqual(callSignal(withCurrent), callSignal(withCurrentOld), 'a changed facts.currentCall changes the signal');
});

test('(b) callSignal is the same for a hire with a different sinceSeconds and currentCallSeconds, and the same string twice for a hire with no calls, answers or facts', () => {
  const a = hire({ calls: ['run_tests FirstTest'], answers: [], facts: { state: 'working', sinceSeconds: 5, currentCall: 'run_tests FirstTest', currentCallSeconds: 3 } });
  const b = hire({ calls: ['run_tests FirstTest'], answers: [], facts: { state: 'working', sinceSeconds: 90, currentCall: 'run_tests FirstTest', currentCallSeconds: 70 } });
  assert.equal(callSignal(a), callSignal(b), 'the seconds counters are not in the signal');
  const bare1 = hire();
  const bare2 = hire();
  assert.equal(callSignal(bare1), callSignal(bare2), 'a hire with no calls, no answers and no facts gives the same string');
  assert.equal(callSignal(bare1), callSignal(bare1), 'and the same string every time');
});
