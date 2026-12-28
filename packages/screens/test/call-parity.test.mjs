// Call parity: the React copy of each screen makes every port call its Svelte copy makes (the Svelte set is a subset of the React set).
// A call only the React copy makes is allowed. The Svelte files are the studio's own, read as text at the jawata-studio commit
// studio.ref names (scripts/studio-checkout.mjs: JAWATA_STUDIO, or jawata-studio beside this repository); nothing is imported.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PORT_CALLS } from '../dist/index.js';
import { studioFileAtRef } from '../../../scripts/studio-checkout.mjs';

const studio = (file) => studioFileAtRef(`src/lib/components/${file}`);
const react = (file) => readFileSync(new URL(`../src/${file}`, import.meta.url), 'utf8');

/** The value names a Svelte file imports from its port module, type-only names left out, restricted to the port's calls. */
const svelteCalls = (text) => {
  const names = new Set();
  for (const match of text.matchAll(/import\s*(type\s+)?\{([^}]*)\}\s*from\s*["']\.\.\/api\/port["']/g)) {
    if (match[1]) continue;
    for (const part of match[2].split(',')) {
      const name = part.trim();
      if (!name || name.startsWith('type ')) continue;
      const bare = name.split(/\s+as\s+/)[0].trim();
      if (Object.hasOwn(PORT_CALLS, bare)) names.add(bare);
    }
  }
  return names;
};

/** The port calls a React file makes: every port.<name>( . */
const reactCalls = (text) => new Set([...text.matchAll(/\bport\.([A-Za-z_]\w*)\s*\(/g)].map(m => m[1]));

/** Asserts the Svelte set of calls is inside the React set, naming any call missing from the React copy. */
const assertParity = (svelteFile, reactFile, extra = []) => {
  const want = new Set([...svelteCalls(studio(svelteFile)), ...extra]);
  const have = reactCalls(react(reactFile));
  const missing = [...want].filter(name => !have.has(name)).sort();
  assert.deepEqual(missing, [], `${reactFile} lacks the calls of ${svelteFile}: ${missing.join(', ')}`);
};

// openFolders is a method of the webview host, not a key of PORT_CALLS, so the restriction to the port's keys leaves it out:
// the React Memory chooses a folder with openDialog and directory: true instead.
test('the Seats screen makes every call the Seats view makes', () => {
  // App.svelte runs appStore.deploySeats() on the changed event the Seats view dispatches, so deploySeats is part of its set.
  assertParity('SeatsView.svelte', 'Seats.tsx', ['deploySeats']);
});

test('the Memory screen makes every call the Memory view makes', () => {
  assertParity('MemoryView.svelte', 'Memory.tsx');
});

test('the Reporting screen makes every call the Field view makes', () => {
  assertParity('FieldView.svelte', 'Reporting.tsx');
});

test('the Workflow screen makes every call the Workflow view makes', () => {
  // App.svelte runs appStore.deploySeats() on the changed event the Workflow view dispatches, so deploySeats is part of its set.
  assertParity('WorkflowView.svelte', 'Workflow.tsx', ['deploySeats']);
});
