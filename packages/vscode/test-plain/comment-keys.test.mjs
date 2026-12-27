// The keys of the grey text in a comment field: Tab takes the next word, Shift+Tab the whole text, Ctrl+Right is no longer a key
// of it, the Right arrow takes nothing; each is bound only while the comment editor is focused and its inline suggestion shows,
// and the four keybindings that were there before stay unchanged.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const PACKAGE = fileURLToPath(new URL('..', import.meta.url));
const manifest = JSON.parse(readFileSync(join(PACKAGE, 'package.json'), 'utf8'));
const bindings = manifest.contributes.keybindings;

test('Tab takes the next word of the grey text in a comment field, and not while the suggest list is open', () => {
  const entry = bindings.find(b => b.key === 'tab');
  assert.ok(entry, 'a tab keybinding is contributed');
  assert.equal(entry.command, 'editor.action.inlineSuggest.acceptNextWord');
  assert.equal(entry.when, 'commentEditorFocused && inlineSuggestionVisible && !suggestWidgetVisible');
});

test('Shift+Tab takes the whole grey text in a comment field', () => {
  const entry = bindings.find(b => b.key === 'shift+tab');
  assert.ok(entry, 'a shift+tab keybinding is contributed');
  assert.equal(entry.command, 'editor.action.inlineSuggest.commit');
  assert.equal(entry.when, 'commentEditorFocused && inlineSuggestionVisible');
});

test('Ctrl+Right moves the cursor word by word in a comment field, and is not a key of the grey text', () => {
  const entry = bindings.find(b => b.key === 'ctrl+right');
  assert.ok(entry, 'a ctrl+right keybinding is contributed');
  assert.equal(entry.command, 'cursorWordEndRight');
  assert.equal(entry.when, 'commentEditorFocused && inlineSuggestionVisible');
});

test('no keybinding takes the Right arrow', () => {
  assert.equal(bindings.find(b => b.key === 'right'), undefined);
});

test('every one of the three entries is bound only while the comment editor is focused and its inline suggestion shows', () => {
  for (const key of ['tab', 'shift+tab', 'ctrl+right']) {
    const entry = bindings.find(b => b.key === key);
    assert.ok(entry, `${key} is contributed`);
    assert.ok(entry.when.includes('commentEditorFocused'), `${key} requires a focused comment editor`);
    assert.ok(entry.when.includes('inlineSuggestionVisible'), `${key} requires a visible inline suggestion`);
  }
});

test('the four keybindings that were there before are still present and unchanged', () => {
  assert.deepStrictEqual(bindings.find(b => b.command === 'jawataChat.openChat'), {
    command: 'jawataChat.openChat', key: 'ctrl+alt+j', mac: 'cmd+alt+j',
  });
  assert.deepStrictEqual(bindings.find(b => b.command === 'jawataChat.cancelTurn'), {
    command: 'jawataChat.cancelTurn', key: 'escape', when: 'jawataChat.turnInProgress',
  });
  assert.deepStrictEqual(bindings.find(b => b.command === 'jawataChat.setTeamSingle'), {
    command: 'jawataChat.setTeamSingle', key: 'ctrl+alt+a', mac: 'cmd+alt+a', when: 'focusedView =~ /^jawata-chat-view/',
  });
  assert.deepStrictEqual(bindings.find(b => b.command === 'jawataChat.askSide'), {
    command: 'jawataChat.askSide', key: 'ctrl+alt+s', mac: 'cmd+alt+s',
  });
});
