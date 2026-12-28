// S10c-5 (jawata-java half): the manifest's commands, settings and snippets, read from disk.
// Reads package.json, .vscodeignore and snippets/java.json relative to this file; no build step.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const manifest = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
const contributes = manifest.contributes;
const properties = contributes.configuration.properties;

const NEW_COMMANDS = [
  ['java.projectConfiguration.update', 'jawata Java: Update Project Configuration'],
  ['java.project.import.command', 'jawata Java: Import Java Projects into Workspace'],
  ['java.workspace.compile', 'jawata Java: Compile Workspace'],
  ['java.project.build', 'jawata Java: Rebuild Projects'],
  ['java.clean.workspace', 'jawata Java: Clean the Java Workspace'],
  ['java.runtimes.add', 'jawata Java: Add a Java Runtime'],
];

const EXISTING_COMMANDS = [
  'jawataJava.showLog',
  'jawataJava.restartServer',
  'jawataJava.refreshProjects',
  'jawataJava.createProject',
  'jawataJava.refreshMaven',
  'jawataJava.profile',
];

const SNIPPET_PREFIXES = [
  'main', 'sysout', 'syserr', 'class', 'interface', 'enum', 'record', 'if',
  'ifelse', 'for', 'foreach', 'while', 'switch', 'trycatch',
];

// Turns one .vscodeignore pattern into a regular expression: ** spans folders, * does not.
function globToRegExp(glob) {
  let re = '';
  for (let i = 0; i < glob.length; i++) {
    const c = glob[i];
    if (c === '*') {
      if (glob[i + 1] === '*') {
        re += '.*';
        i++;
        if (glob[i + 1] === '/') i++;
      } else {
        re += '[^/]*';
      }
    } else {
      re += c.replace(/[.+^${}()|[\]\\?]/g, '\\$&');
    }
  }
  return new RegExp('^' + re + '$');
}

test('the six new commands are listed once each with the titles named in the brief', () => {
  const commands = contributes.commands;
  for (const [id, title] of NEW_COMMANDS) {
    const rows = commands.filter((c) => c.command === id);
    assert.equal(rows.length, 1, `${id} listed ${rows.length} times`);
    assert.equal(rows[0].title, title, `${id} has the wrong title`);
  }
  const ids = commands.map((c) => c.command);
  assert.equal(new Set(ids).size, ids.length, 'a command id is listed twice');
});

test('the six existing jawataJava command ids are still listed', () => {
  const ids = contributes.commands.map((c) => c.command);
  for (const id of EXISTING_COMMANDS) {
    assert.ok(ids.includes(id), `${id} is no longer listed`);
  }
});

test('the three new settings exist with exactly the types and defaults named in the brief', () => {
  const formatter = properties['jawata.formatter.profile'];
  assert.ok(formatter, 'jawata.formatter.profile is missing');
  assert.equal(formatter.type, 'string');
  assert.equal(formatter.default, '');
  assert.equal(typeof formatter.description, 'string');

  const annotation = properties['jawata.annotation.processing'];
  assert.ok(annotation, 'jawata.annotation.processing is missing');
  assert.equal(annotation.type, 'boolean');
  assert.equal(annotation.default, false);
  assert.equal(typeof annotation.description, 'string');

  const runtimes = properties['jawataJava.runtimes'];
  assert.ok(runtimes, 'jawataJava.runtimes is missing');
  assert.equal(runtimes.type, 'array');
  assert.deepEqual(runtimes.default, []);
});

test('jawataJava.runtimes has scope machine and its items require name and path', () => {
  const runtimes = properties['jawataJava.runtimes'];
  assert.ok(runtimes, 'jawataJava.runtimes is missing');
  assert.equal(runtimes.scope, 'machine');
  assert.equal(runtimes.items.type, 'object');
  assert.ok(runtimes.items.required.includes('name'), 'name is not required');
  assert.ok(runtimes.items.required.includes('path'), 'path is not required');
  assert.equal(runtimes.items.properties.name.type, 'string');
  assert.equal(runtimes.items.properties.path.type, 'string');
  assert.equal(runtimes.items.properties.default.type, 'boolean');
});

test('the three pre-existing settings keep their types', () => {
  assert.equal(properties['jawataJava.server'].type, 'object');
  assert.equal(properties['jawataJava.studio'].type, 'object');
  assert.equal(properties['jawataJava.rivalExtensions'].type, 'array');
});

test('snippets/java.json parses and its prefixes are exactly the 14 named in the brief', () => {
  const snippets = JSON.parse(readFileSync(join(root, 'snippets', 'java.json'), 'utf8'));
  const entries = Object.values(snippets);
  const prefixes = entries.map((e) => e.prefix).sort();
  assert.deepEqual(prefixes, [...SNIPPET_PREFIXES].sort());
  for (const entry of entries) {
    assert.equal(typeof entry.prefix, 'string', 'a snippet has no prefix string');
    assert.ok(Array.isArray(entry.body) && entry.body.length > 0, `${entry.prefix} has no body lines`);
    assert.ok(typeof entry.description === 'string' && entry.description.length > 0, `${entry.prefix} has no description`);
  }
});

test('the manifest names language java and a snippet path that exists on disk', () => {
  assert.deepEqual(contributes.snippets, [{ language: 'java', path: './snippets/java.json' }]);
  assert.ok(existsSync(join(root, 'snippets', 'java.json')), 'snippets/java.json is not on disk');
});

test('the snippet path is not excluded by .vscodeignore', () => {
  const patterns = readFileSync(join(root, '.vscodeignore'), 'utf8')
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith('#'));
  for (const pattern of patterns) {
    assert.equal(globToRegExp(pattern).test('snippets/java.json'), false, `.vscodeignore pattern ${pattern} excludes the snippet file`);
  }
});

const PROJECT_COMMANDS_MANIFEST = [
  ['java.project.updateSourceAttachment.command', 'jawata Java: Attach Source to a Library'],
  ['java.project.addToSourcePath.command', 'jawata Java: Add Folder to Java Source Path'],
  ['java.project.removeFromSourcePath.command', 'jawata Java: Remove Folder from Java Source Path'],
  ['java.project.listSourcePaths.command', 'jawata Java: List Java Source Paths'],
  ['java.project.createModuleInfo.command', 'jawata Java: Create module-info.java'],
  ['java.action.filesExplorerPasteAction', 'jawata Java: Paste Files and Fix Package'],
];

test('the six project and paste commands are listed once each with the titles named in the brief, and no command id occurs twice', () => {
  const commands = contributes.commands;
  for (const [id, title] of PROJECT_COMMANDS_MANIFEST) {
    const rows = commands.filter((c) => c.command === id);
    assert.equal(rows.length, 1, `${id} listed ${rows.length} times`);
    assert.equal(rows[0].title, title, `${id} has the wrong title`);
  }
  const ids = commands.map((c) => c.command);
  assert.equal(new Set(ids).size, ids.length, 'a command id is listed twice');
});

test('the keybinding for the paste command names the key ctrl+v, the mac key cmd+v and the when clause named in the brief', () => {
  const rows = (contributes.keybindings ?? []).filter((k) => k.command === 'java.action.filesExplorerPasteAction');
  assert.equal(rows.length, 1, `the paste command has ${rows.length} keybindings`);
  assert.equal(rows[0].key, 'ctrl+v');
  assert.equal(rows[0].mac, 'cmd+v');
  assert.equal(rows[0].when, 'filesExplorerFocus && !explorerResourceIsRoot && !inputFocus');
});

test('the earlier java.* and jawataJava.* command ids are still listed', () => {
  const ids = contributes.commands.map((c) => c.command);
  for (const [id] of NEW_COMMANDS) {
    assert.ok(ids.includes(id), `${id} is no longer listed`);
  }
  for (const id of EXISTING_COMMANDS) {
    assert.ok(ids.includes(id), `${id} is no longer listed`);
  }
});
