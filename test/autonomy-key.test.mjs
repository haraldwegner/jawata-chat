// 28h-bugfixes H14 (2026-12-05, root cause step): the autocontinue switch moved with no press he remembers, and the chat's own key for it
// (Ctrl+Alt+A) had no `when` clause, so it switched autocontinue from anywhere in VS Code. It now acts only while the chat's view has focus.
// 28i 1.7: the Autocontinue switch became the Team / Single mode switch; Ctrl+Alt+A is now the command jawataChat.setTeamSingle, and the property is the same.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const pkg = JSON.parse(readFileSync(new URL('../packages/vscode/package.json', import.meta.url), 'utf8'));

test('28h-bugfixes H14: the key that switches the mode (Team / Single) acts only while the chat view has focus', () => {
  const bindings = pkg.contributes.keybindings.filter(k => k.command === 'jawataChat.setTeamSingle');
  assert.ok(bindings.length > 0, 'PROOF OF LIFE: the switch has a key');
  for (const binding of bindings) {
    assert.match(binding.when ?? '', /focusedView =~ \/\^jawata-chat-view\//, `THE CLAIM: ${binding.key} switches the mode from anywhere`);
  }
});
