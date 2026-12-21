// Every custom property the stylesheet READS is one it DEFINES (ledger 28i-UX-10: .consult-agent read --jc-muted, which no rule defines;
// the quiet colour is --jc-quiet). A name the host editor supplies is not the stylesheet's to define: the --jc-host-* inputs and
// any name that does not start with --jc- are skipped.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CHAT_CSS } from '../dist/styles.js';

/** Host-supplied names: the host's adapter sets --jc-host-<name>, and the stylesheet falls back when it does not. */
const HOST_SUPPLIED = /^--jc-host-/;

/** [selectors, body] of each plain rule (not the keyframes blocks, which hold rules of their own). */
function rulesOf(css) {
  const rules = [];
  const stripped = css.replace(/@keyframes[^{]+\{(?:[^{}]*\{[^}]*\})*[^}]*\}/g, '');
  for (const match of stripped.matchAll(/([^{}@]+)\{([^{}]*)\}/g)) { rules.push([match[1].trim(), match[2]]); }
  return rules;
}

test('every --jc- custom property the stylesheet reads is one it defines', () => {
  const defined = new Set([...CHAT_CSS.matchAll(/(--[\w-]+)\s*:/g)].map(m => m[1]));
  const problems = [];
  for (const [selectors, body] of rulesOf(CHAT_CSS)) {
    for (const match of body.matchAll(/var\(\s*(--[\w-]+)/g)) {
      const name = match[1];
      if (!name.startsWith('--jc-') || HOST_SUPPLIED.test(name) || defined.has(name)) continue;
      problems.push(`${name} is read by the rule ${selectors} but no rule defines it`);
    }
  }
  assert.deepEqual(problems, [], `undefined colours:\n${problems.join('\n')}`);
});
