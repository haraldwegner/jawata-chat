import * as assert from 'assert';
import * as vscode from 'vscode';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

// The real file-system watcher of the editor, in a real window: the window's folder is the one of .vscode-test.mjs label `markers`, and the
// studio is the stub of test-markers/stub-studio.mjs, which records one line per call. A marker made in the window must give exactly one more call.
suite('A project marker made in a real window gives one look of the studio', () => {
  const dir = process.env.JAWATA_MARKERS_DIR ?? '';
  const calls = path.join(dir, 'studio-calls.jsonl');
  const count = (): number => (fs.existsSync(calls) ? fs.readFileSync(calls, 'utf8').split('\n').filter(l => l.trim() !== '').length : 0);
  const wait = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));
  // the quiet period of the chat is 1500 ms after the last create; the margin is for the look itself
  const settle = 3500;
  // polls until the studio's look has landed (the count is above `before`), then waits one more `settle` for the look itself
  const waitForLook = async (before: number) => {
    const end = Date.now() + 20000;
    while (count() <= before && Date.now() < end) { await wait(100); }
    await wait(settle);
  };

  // before each test: waits until the count has not changed for `settle` ms, so a late look of an earlier test cannot fall into this one
  setup(async function () {
    this.timeout(40000);
    let last = count();
    let quietSince = Date.now();
    const end = Date.now() + 20000;
    while (Date.now() < end) {
      await wait(100);
      const now = count();
      if (now !== last) { last = now; quietSince = Date.now(); }
      else if (Date.now() - quietSince >= settle) { return; }
    }
  });

  suiteSetup(async function () {
    this.timeout(90000);
    // the editor does not activate the extension by itself in the test host: its own start is what makes the activation look of the studio
    await vscode.extensions.getExtension('jawata.jawata-chat')!.activate();
    const end = Date.now() + 60000;
    while (count() < 1 && Date.now() < end) { await wait(100); }
    assert.ok(count() >= 1, `no activation look of the studio in ${dir} (the stub recorded ${count()} calls)`);
    await wait(settle);
  });

  test('a pom.xml created in an existing folder of the window gives exactly one look', async function () {
    this.timeout(60000);
    const before = count();
    fs.writeFileSync(path.join(dir, 'pom.xml'), '<project/>');
    await waitForLook(before);
    assert.strictEqual(count() - before, 1, `a pom.xml created in the window gave ${count() - before} looks, not one`);
  });

  test('a project made in one go (mkdir -p, its pom.xml and a source file) gives exactly one look', async function () {
    this.timeout(60000);
    const before = count();
    const project = path.join(dir, 'made', 'x');
    fs.mkdirSync(path.join(project, 'src', 'main', 'java', 'com', 'example'), { recursive: true });
    // an agent's file write is a separate step, far later than the watcher's start on a folder made just now
    await wait(500);
    fs.writeFileSync(path.join(project, 'pom.xml'), '<project/>');
    fs.writeFileSync(path.join(project, 'src', 'main', 'java', 'com', 'example', 'App.java'), 'package com.example; class App {}');
    await waitForLook(before);
    assert.strictEqual(count() - before, 1, `a project made in one go gave ${count() - before} looks, not one`);
  });

  test('a project copied in from outside the window gives exactly one look', async function () {
    this.timeout(60000);
    const outside = fs.mkdtempSync(path.join(os.tmpdir(), 'jawata-markers-outside-'));
    const source = path.join(outside, 'y');
    fs.mkdirSync(path.join(source, 'src', 'main', 'java'), { recursive: true });
    fs.writeFileSync(path.join(source, 'pom.xml'), '<project/>');
    fs.writeFileSync(path.join(source, 'src', 'main', 'java', 'App.java'), 'class App {}');
    const before = count();
    fs.cpSync(source, path.join(dir, 'copied'), { recursive: true });
    await waitForLook(before);
    assert.strictEqual(count() - before, 1, `a project copied in gave ${count() - before} looks, not one`);
  });

  test('a project copied in while the studio answers 2600 ms late gives exactly one look', async function () {
    this.timeout(60000);
    const outside = fs.mkdtempSync(path.join(os.tmpdir(), 'jawata-markers-outside-'));
    const source = path.join(outside, 'z');
    fs.mkdirSync(path.join(source, 'src', 'main', 'java'), { recursive: true });
    fs.writeFileSync(path.join(source, 'pom.xml'), '<project/>');
    fs.writeFileSync(path.join(source, 'src', 'main', 'java', 'App.java'), 'class App {}');
    const before = count();
    fs.writeFileSync(path.join(dir, 'studio-delay-ms'), '2600');
    try {
      fs.cpSync(source, path.join(dir, 'copied-late'), { recursive: true });
      await waitForLook(before);
      assert.strictEqual(count() - before, 1, `a project copied in with a slow studio gave ${count() - before} looks, not one`);
    } finally {
      fs.rmSync(path.join(dir, 'studio-delay-ms'), { force: true });
    }
  });
});
