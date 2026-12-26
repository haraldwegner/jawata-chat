// The walkthrough content of the two extensions: their manifests hold the steps, each step calls a command, and the list of commands is pinned.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const VSCODE = join(here, '..');
const VSCODE_JAVA = join(here, '..', '..', 'vscode-java');

const manifestOf = (pkgFolder) => JSON.parse(readFileSync(join(pkgFolder, 'package.json'), 'utf8'));

const CHAT = {
  folder: VSCODE,
  id: 'jawataChat.start',
  title: 'Get started with jawata chat',
  description: 'A short tour through the jawata chat.',
  steps: [
    { id: 'jawataChat.start.openChat', title: 'Open the chat', command: 'jawataChat.openChat', media: 'media/walkthrough/open-chat.md' },
    { id: 'jawataChat.start.connectAgent', title: 'Connect an agent', command: 'jawataChat.connectAgent', media: 'media/walkthrough/connect-agent.md' },
    { id: 'jawataChat.start.agentControl', title: 'See your seats and skills', command: 'jawataChat.openAgentControl', media: 'media/walkthrough/agent-control.md' },
    { id: 'jawataChat.start.wizard', title: 'Choose your agents and languages', command: 'jawataChat.openWizard', media: 'media/walkthrough/wizard.md', when: 'config.jawataChat.wizard' },
  ],
};

const JAVA = {
  folder: VSCODE_JAVA,
  id: 'jawataJava.start',
  title: 'Get started with jawata Java',
  description: 'A short tour through the jawata Java views.',
  steps: [
    { id: 'jawataJava.start.openFolder', title: 'Open a Java project folder', command: 'workbench.action.files.openFolder', media: 'media/walkthrough/open-folder.md' },
    { id: 'jawataJava.start.projects', title: 'See your Java projects', command: 'jawataJava.projects.focus', media: 'media/walkthrough/projects.md' },
    { id: 'jawataJava.start.createProject', title: 'Create a Java project', command: 'jawataJava.createProject', media: 'media/walkthrough/create-project.md' },
  ],
};

const ORDER = [
  'jawataChat.openChat', 'jawataChat.connectAgent', 'jawataChat.openAgentControl', 'jawataChat.openWizard',
  'workbench.action.files.openFolder', 'jawataJava.projects.focus', 'jawataJava.createProject',
];

// The walkthrough of the given id in the manifest of its package, or undefined when it is missing.
function walkthroughOf(spec) {
  const list = manifestOf(spec.folder).contributes?.walkthroughs ?? [];
  return list.find((w) => w.id === spec.id);
}

test('both manifests parse and each holds its walkthrough with the steps named, in order', () => {
  for (const spec of [CHAT, JAVA]) {
    const walk = walkthroughOf(spec);
    assert.ok(walk, `${spec.id} is missing`);
    assert.equal(walk.title, spec.title);
    assert.equal(walk.description, spec.description);
    assert.deepEqual(walk.steps.map((s) => s.id), spec.steps.map((s) => s.id));
  }
});

test('every step has an id, title and description, a non-empty media file of its package and one completion event for its command', () => {
  for (const spec of [CHAT, JAVA]) {
    const walk = walkthroughOf(spec);
    for (const step of walk.steps) {
      const want = spec.steps.find((s) => s.id === step.id);
      assert.ok(step.id && step.title && step.description, `${step.id} has id, title and description`);
      assert.equal(step.title, want.title, `${step.id} title`);
      assert.equal(step.media?.markdown, want.media, `${step.id} media`);
      const file = join(spec.folder, step.media.markdown);
      assert.ok(existsSync(file), `${file} exists`);
      assert.ok(statSync(file).size > 0, `${file} is not empty`);
      assert.deepEqual(step.completionEvents, [`onCommand:${want.command}`], `${step.id} completion event`);
      assert.ok(step.description.includes(`command:${want.command}`), `${step.id} description links ${want.command}`);
    }
  }
});

test('the command of every step is contributed by its manifest or is an allowed built-in or view focus command of it', () => {
  for (const spec of [CHAT, JAVA]) {
    const manifest = manifestOf(spec.folder);
    const contributed = new Set((manifest.contributes?.commands ?? []).map((c) => c.command));
    const views = (manifest.contributes?.views ? Object.values(manifest.contributes.views).flat() : []).map((v) => `${v.id}.focus`);
    const allowed = new Set(['workbench.action.files.openFolder', ...views]);
    for (const step of walkthroughOf(spec).steps) {
      const command = spec.steps.find((s) => s.id === step.id).command;
      assert.ok(contributed.has(command) || allowed.has(command), `${command} is contributed or allowed`);
    }
  }
});

test('the wizard step carries when config.jawataChat.wizard, and no other step carries a when', () => {
  const steps = walkthroughOf(CHAT).steps;
  assert.equal(steps.find((s) => s.id === 'jawataChat.start.wizard').when, 'config.jawataChat.wizard');
  assert.deepEqual(steps.filter((s) => s.when !== undefined).map((s) => s.id), ['jawataChat.start.wizard']);
});

test('the commands of both walkthroughs in step order are exactly the list the jawata-ide frame draws', () => {
  const commands = [...walkthroughOf(CHAT).steps, ...walkthroughOf(JAVA).steps]
    .map((step) => step.completionEvents[0].replace(/^onCommand:/, ''));
  assert.deepEqual(commands, ORDER);
});
