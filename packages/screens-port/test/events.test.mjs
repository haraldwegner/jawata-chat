// The events that cross the port: each full name, and the owner that fires it (the owner table of 28l S3).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as port from '../dist/index.js';

const OWNERS = ['engine', 'manager', 'host'];
const EXPECTED = {
  'jawata://settings-changed': 'manager',
  'jawata://editor-prompts-changed': 'manager',
  'jawata://quit-requested': 'host',
  'jawata://brain-login-failed': 'manager',
};

test('PORT_EVENTS is exported', () => {
  assert.ok(port.PORT_EVENTS !== undefined, 'PORT_EVENTS is exported from the port package');
});

test('PORT_EVENTS has exactly the four event names', () => {
  assert.deepEqual(Object.keys(port.PORT_EVENTS).sort(), Object.keys(EXPECTED).sort());
});

test('each event name starts with jawata://', () => {
  for (const name of Object.keys(port.PORT_EVENTS)) {
    assert.ok(name.startsWith('jawata://'), `${name} starts with jawata://`);
  }
});

test('the owner of each event is the one that fires it', () => {
  const owners = Object.fromEntries(Object.entries(port.PORT_EVENTS).map(([name, row]) => [name, row.owner]));
  assert.deepEqual(owners, EXPECTED);
});

test('every event owner is one of the three owners', () => {
  for (const [name, row] of Object.entries(port.PORT_EVENTS)) {
    assert.ok(OWNERS.includes(row.owner), `${name} has owner ${row.owner}`);
  }
});
