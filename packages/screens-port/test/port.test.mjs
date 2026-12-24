// A characterization of the port rows as they were before the move: they pass at once because the port moved unchanged.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as port from '../dist/index.js';

const kindOf = (v) => typeof v === 'string' ? v : v.kind;

test('PORT_CALLS has exactly 62 rows', () => {
  assert.equal(Object.keys(port.PORT_CALLS).length, 62);
});

test('theme is the only PORT_CALLS row of kind at-once', () => {
  const atOnce = Object.entries(port.PORT_CALLS).filter(([, v]) => kindOf(v) === 'at-once').map(([k]) => k);
  assert.deepEqual(atOnce, ['theme']);
});

test('HOST_VARIABLES lists the five screen variables in order', () => {
  assert.deepEqual(port.HOST_VARIABLES, [
    '--screen-background', '--screen-foreground', '--screen-accent', '--screen-font', '--screen-font-size',
  ]);
});
