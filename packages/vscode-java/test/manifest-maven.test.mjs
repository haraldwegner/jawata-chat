// The manifest of jawata Java for the Maven view and the create-project command: the view, the commands, the welcome links, the title
// button and the third walkthrough step are each pinned here, read from package.json as the editor reads it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const ROOT = join(here, '..');
const manifest = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'));
const contributes = manifest.contributes;

const commandLinks = (text) => [...String(text).matchAll(/\(command:([^)\s]+)\)/g)].map((m) => m[1]);

test('the view jawataJava.maven is in the explorer views after jawataJava.projects', () => {
  const ids = contributes.views.explorer.map((v) => v.id);
  assert.deepEqual(ids, ['jawataJava.projects', 'jawataJava.maven']);
  const maven = contributes.views.explorer.find((v) => v.id === 'jawataJava.maven');
  assert.equal(maven.name, 'Maven');
  assert.equal(maven.contextualTitle, 'Maven');
});

test('both new commands are contributed with the titles given', () => {
  const commands = contributes.commands;
  const create = commands.find((c) => c.command === 'jawataJava.createProject');
  assert.ok(create, 'jawataJava.createProject is contributed');
  assert.equal(create.title, 'jawata Java: Create Java Project');
  const refresh = commands.find((c) => c.command === 'jawataJava.refreshMaven');
  assert.ok(refresh, 'jawataJava.refreshMaven is contributed');
  assert.equal(refresh.title, 'Refresh');
  assert.equal(refresh.icon, '$(refresh)');
});

test('the welcome content of jawataJava.maven and of jawataJava.projects each holds the link to command:jawataJava.createProject', () => {
  for (const view of ['jawataJava.maven', 'jawataJava.projects']) {
    const entries = contributes.viewsWelcome.filter((w) => w.view === view);
    assert.ok(entries.length > 0, `${view} has a welcome entry`);
    const links = entries.flatMap((w) => commandLinks(w.contents));
    assert.ok(links.includes('jawataJava.createProject'), `${view} welcome links jawataJava.createProject`);
  }
});

test('view/title holds the refreshMaven entry for the Maven view with the when given', () => {
  const entries = contributes.menus['view/title'];
  const entry = entries.find((e) => e.command === 'jawataJava.refreshMaven');
  assert.ok(entry, 'view/title holds refreshMaven');
  assert.equal(entry.when, 'view == jawataJava.maven');
  assert.equal(entry.group, 'navigation');
});

test('the walkthrough jawataJava.start has the three step ids in order, the third calls jawataJava.createProject with its completion event and a non-empty media file', () => {
  const walk = contributes.walkthroughs.find((w) => w.id === 'jawataJava.start');
  assert.ok(walk, 'jawataJava.start exists');
  assert.deepEqual(walk.steps.map((s) => s.id), [
    'jawataJava.start.openFolder',
    'jawataJava.start.projects',
    'jawataJava.start.createProject',
  ]);
  const step = walk.steps[2];
  assert.equal(step.title, 'Create a Java project');
  assert.equal(step.description, 'Create a new Maven project with one class. [Create a Java project](command:jawataJava.createProject)');
  assert.deepEqual(step.completionEvents, ['onCommand:jawataJava.createProject']);
  assert.equal(step.media.markdown, 'media/walkthrough/create-project.md');
  const file = join(ROOT, step.media.markdown);
  assert.ok(existsSync(file), `${file} exists`);
  assert.ok(statSync(file).size > 0, `${file} is not empty`);
});

test('every command named in a viewsWelcome link or a menu entry is a contributed command', () => {
  const contributed = new Set(contributes.commands.map((c) => c.command));
  const named = [
    ...contributes.viewsWelcome.flatMap((w) => commandLinks(w.contents)),
    ...Object.values(contributes.menus).flat().map((e) => e.command),
  ];
  for (const command of named) {
    assert.ok(contributed.has(command), `${command} is contributed`);
  }
});
