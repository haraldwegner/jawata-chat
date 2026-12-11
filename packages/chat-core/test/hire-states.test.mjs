// C14-4: the working rule of a hire is one declaration, and every hire state the contract names is classified by it, once.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { HIRE_STATES } from '@jawata/acp-contract';
import * as view from '../dist/view-entry.js';
import { WORKING_HIRE_STATES } from '../dist/view-state.js';

// The expected classification: true = the hire still works. A state the contract adds must be listed here, or the test is red.
const WORKS = { running: true, compacting: true, stalled: true, done: false, failed: false, refused: false };

test('the working rule has one declared list, and it names exactly the states that work', () => {
  assert.ok(Array.isArray(WORKING_HIRE_STATES), 'the working states are one declared list in view-state, not restated');
  assert.deepEqual([...WORKING_HIRE_STATES].sort(), Object.keys(WORKS).filter(s => WORKS[s]).sort());
});

test('every hire state of the contract is classified as working or not, and isWorking agrees with the table', () => {
  assert.deepEqual([...HIRE_STATES].sort(), Object.keys(WORKS).sort(), 'a state the contract adds is classified here first');
  for (const state of HIRE_STATES) {
    assert.equal(view.isWorking({ state }), WORKS[state], `isWorking(${state})`);
  }
});
