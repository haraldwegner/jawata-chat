import assert from 'node:assert/strict';
import { test } from 'node:test';
import { localAccountName } from '../dist/account.js';

test('on a GitHub build machine the service account runner is no name a recording must not hold', () => {
  assert.equal(localAccountName('runner', { GITHUB_ACTIONS: 'true' }), '');
});

test('a person\'s account is refused on GitHub too, and runner is refused anywhere else', () => {
  assert.equal(localAccountName('harald', { GITHUB_ACTIONS: 'true' }), 'harald');
  assert.equal(localAccountName('runner', {}), 'runner');
  assert.equal(localAccountName('harald', {}), 'harald');
});
