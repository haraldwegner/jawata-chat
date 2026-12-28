import * as assert from 'assert';
import * as vscode from 'vscode';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { createMarkerWatch, folderHoldsMarker, handOnEveryProjectMarker, handOnEveryProjectMarkerOnce, lookAfterStudio, onEveryOutcome, watcherExcluded, windowName } from '../host/lookAfterStudio';
import type { StudioOutcome, StudioStart } from '@jawata/studio-start';

// jawata-studio src-tauri/src/manager_service.rs PROJECT_MARKERS, rendered by editor_launch.rs project_marker_globs, at b9ddc146
const STUDIO_MARKER_GLOBS = [
  '**/pom.xml', '**/build.gradle', '**/build.gradle.kts', '**/settings.gradle', '**/settings.gradle.kts', '**/src/main/java',
  '**/src/test/java', '**/.project', '**/.classpath', '**/META-INF/MANIFEST.MF', '**/plugin.xml', '**/feature.xml',
];

suite('The watch follows the latest list of markers an outcome names', () => {
  const outcomeOf = (projectMarkers?: string[]) => ({ kind: 'none', why: 'test', ...(projectMarkers === undefined ? {} : { projectMarkers }) }) as unknown as StudioOutcome;

  function capturedSubscription() {
    let listener: ((o: StudioOutcome) => void) | undefined;
    const subscribe = (l: (o: StudioOutcome) => void) => { listener = l; return new vscode.Disposable(() => { listener = undefined; }); };
    return { subscribe, fire: (o: StudioOutcome) => listener?.(o), subscribed: () => listener !== undefined };
  }

  function fakeWatchOne() {
    const installed: string[][] = [];
    let disposedWatches = 0;
    const watchOne = (_s: StudioStart, markers: readonly string[]) => { installed.push([...markers]); return new vscode.Disposable(() => { disposedWatches++; }); };
    return { installed, watchOne, disposedWatches: () => disposedWatches };
  }

  test('a first outcome with markers installs exactly one watch, for those markers', () => {
    const sub = capturedSubscription();
    const fake = fakeWatchOne();
    const listening = handOnEveryProjectMarkerOnce({} as StudioStart, sub.subscribe, fake.watchOne);
    try {
      sub.fire(outcomeOf(['**/pom.xml']));
      assert.deepStrictEqual(fake.installed, [['**/pom.xml']], 'the first outcome with markers did not install the watch for them');
    } finally {
      listening.dispose();
    }
  });

  test('a first outcome without markers installs none, and a later outcome with markers installs exactly one', () => {
    const sub = capturedSubscription();
    const fake = fakeWatchOne();
    const listening = handOnEveryProjectMarkerOnce({} as StudioStart, sub.subscribe, fake.watchOne);
    try {
      sub.fire(outcomeOf());
      assert.strictEqual(fake.installed.length, 0, 'an outcome without markers installed a watch');
      sub.fire(outcomeOf(['**/pom.xml']));
      assert.strictEqual(fake.installed.length, 1, `a later outcome with markers installed ${fake.installed.length} watches, not one`);
    } finally {
      listening.dispose();
    }
  });

  function watchesOf() {
    const installed: string[][] = [];
    const disposes: number[] = [];
    const watchOne = (_s: StudioStart, markers: readonly string[]) => {
      const index = installed.length;
      installed.push([...markers]);
      disposes.push(0);
      return new vscode.Disposable(() => { disposes[index]++; });
    };
    return { installed, disposes, watchOne };
  }

  test('a second outcome with a different list reaches the watch install, and the first watch is disposed once', () => {
    const sub = capturedSubscription();
    const w = watchesOf();
    const listening = handOnEveryProjectMarkerOnce({} as StudioStart, sub.subscribe, w.watchOne);
    try {
      sub.fire(outcomeOf(['**/pom.xml']));
      sub.fire(outcomeOf(['**/pom.xml', '**/build.gradle']));
      assert.deepStrictEqual(w.installed, [['**/pom.xml'], ['**/pom.xml', '**/build.gradle']], 'the second list did not reach the watch install');
      assert.deepStrictEqual(w.disposes, [1, 0], 'the first watch was not disposed exactly once');
    } finally {
      listening.dispose();
    }
  });

  test('a second outcome with the same list installs no second watch and disposes none', () => {
    const sub = capturedSubscription();
    const w = watchesOf();
    const listening = handOnEveryProjectMarkerOnce({} as StudioStart, sub.subscribe, w.watchOne);
    try {
      sub.fire(outcomeOf(['**/pom.xml']));
      sub.fire(outcomeOf(['**/pom.xml']));
      assert.deepStrictEqual(w.installed, [['**/pom.xml']], 'the same list installed a second watch');
      assert.deepStrictEqual(w.disposes, [0], 'the same list disposed the installed watch');
    } finally {
      listening.dispose();
    }
  });

  test('a list that differs only in order counts as different: it installs again and disposes the first watch', () => {
    const sub = capturedSubscription();
    const w = watchesOf();
    const listening = handOnEveryProjectMarkerOnce({} as StudioStart, sub.subscribe, w.watchOne);
    try {
      sub.fire(outcomeOf(['**/pom.xml', '**/build.gradle']));
      sub.fire(outcomeOf(['**/build.gradle', '**/pom.xml']));
      assert.strictEqual(w.installed.length, 2, 'a list differing only in order did not install again');
      assert.deepStrictEqual(w.disposes, [1, 0], 'a list differing only in order did not dispose the first watch');
    } finally {
      listening.dispose();
    }
  });

  test('an outcome without markers or with an empty list changes nothing after a first list', () => {
    const sub = capturedSubscription();
    const w = watchesOf();
    const listening = handOnEveryProjectMarkerOnce({} as StudioStart, sub.subscribe, w.watchOne);
    try {
      sub.fire(outcomeOf(['**/pom.xml']));
      sub.fire(outcomeOf());
      sub.fire(outcomeOf([]));
      assert.deepStrictEqual(w.installed, [['**/pom.xml']], 'an outcome without markers or with an empty list installed a watch');
      assert.deepStrictEqual(w.disposes, [0], 'an outcome without markers or with an empty list disposed the watch');
      sub.fire(outcomeOf(['**/pom.xml']));
      assert.strictEqual(w.installed.length, 1, 'the same first list after the empty outcomes installed again');
    } finally {
      listening.dispose();
    }
  });

  test('disposing after two installs disposes the latest watch, and an outcome after the dispose installs nothing', () => {
    const sub = capturedSubscription();
    const w = watchesOf();
    const listening = handOnEveryProjectMarkerOnce({} as StudioStart, sub.subscribe, w.watchOne);
    sub.fire(outcomeOf(['**/pom.xml']));
    sub.fire(outcomeOf(['**/pom.xml', '**/build.gradle']));
    listening.dispose();
    assert.deepStrictEqual(w.disposes, [1, 1], 'after the dispose the watches were not each disposed exactly once');
    sub.fire(outcomeOf(['**/build.gradle']));
    assert.strictEqual(w.installed.length, 2, 'an outcome after the dispose installed a watch');
  });

  test('outcomes with an empty list of markers install none', () => {
    const sub = capturedSubscription();
    const fake = fakeWatchOne();
    const listening = handOnEveryProjectMarkerOnce({} as StudioStart, sub.subscribe, fake.watchOne);
    try {
      sub.fire(outcomeOf([]));
      assert.strictEqual(fake.installed.length, 0, 'an empty list of markers installed a watch');
    } finally {
      listening.dispose();
    }
  });

  test('disposing the disposable disposes the installed watch and unsubscribes', () => {
    const sub = capturedSubscription();
    const fake = fakeWatchOne();
    const listening = handOnEveryProjectMarkerOnce({} as StudioStart, sub.subscribe, fake.watchOne);
    sub.fire(outcomeOf(['**/pom.xml']));
    listening.dispose();
    assert.strictEqual(fake.disposedWatches(), 1, 'dispose did not dispose the installed watch');
    assert.strictEqual(sub.subscribed(), false, 'dispose did not unsubscribe');
    sub.fire(outcomeOf(['**/pom.xml']));
    assert.strictEqual(fake.installed.length, 1, 'an outcome after the dispose installed a watch');
  });

  test('lookAfterStudio hands its outcome to the listeners registered with onEveryOutcome, not to a disposed one', async () => {
    const fixed = { kind: 'answers', why: 'test', projectMarkers: ['**/pom.xml'] } as unknown as StudioOutcome;
    const studio = { ensure: async () => fixed } as unknown as StudioStart;
    const seen: StudioOutcome[] = [];
    const gone: StudioOutcome[] = [];
    const kept = onEveryOutcome(o => { seen.push(o); });
    const dropped = onEveryOutcome(o => { gone.push(o); });
    dropped.dispose();
    try {
      const got = await lookAfterStudio(studio, ['/w/one'], () => { /* log not read */ }, { window: 'w' });
      assert.strictEqual(got, fixed);
      assert.strictEqual(seen.length, 1, 'the registered listener did not get the outcome');
      assert.strictEqual(gone.length, 0, 'a disposed listener got an outcome');
    } finally {
      kept.dispose();
    }
  });
});

suite('The studio project markers are globs, used as they are', () => {
  const wait = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

  function oneWatch() {
    const emitter = new vscode.EventEmitter<vscode.Uri>();
    let made = 0;
    const watch = () => { made++; return { onDidCreate: emitter.event, dispose() { emitter.dispose(); } }; };
    return { emitter, watch, made: () => made };
  }

  function recordingLook(calls: unknown[]) {
    return async (_s: StudioStart, _f: readonly string[], ask: unknown) => { calls.push(ask); return { kind: 'answers', why: 'test' } as never; };
  }

  test('the one watch is made with the create flag only, and the glob of every create is **/*', () => {
    const asked: { glob: string; create: boolean; change: boolean; del: boolean }[] = [];
    createMarkerWatch('**/*', (g, create, change, del) => {
      asked.push({ glob: g, create, change, del });
      return { onDidCreate: new vscode.EventEmitter<vscode.Uri>().event, dispose() { /* nothing to stop */ } };
    });
    assert.deepStrictEqual(asked.map(a => a.glob), ['**/*'], 'the factory was not asked with the catch-all glob');
    assert.ok(asked.every(a => a.create === false && a.change === true && a.del === true), 'the flags are not false, true, true');
  });

  test('each of the twelve studio globs, made as a real path of a project, gives one look through the default folderHoldsMarker', async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'jawata-globs-'));
    try {
      for (const glob of STUDIO_MARKER_GLOBS) {
        const tail = glob.slice(3);
        const made = path.join(root, tail);
        if (tail === 'src/main/java' || tail === 'src/test/java') {
          fs.mkdirSync(made, { recursive: true });
        } else {
          fs.mkdirSync(path.dirname(made), { recursive: true });
          fs.writeFileSync(made, '');
        }
        const watch = oneWatch();
        const calls: unknown[] = [];
        const listening = handOnEveryProjectMarker({} as StudioStart, [glob], watch.watch, recordingLook(calls) as never, () => ['/w/one'], 40);
        try {
          watch.emitter.fire(vscode.Uri.file(made));
          await wait(150);
          assert.strictEqual(calls.length, 1, `${glob}: a real ${tail} gave ${calls.length} looks, not one`);
        } finally {
          listening.dispose();
        }
      }
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  test('one pom.xml create through the one watch gives exactly one look after the quiet period', async () => {
    const watch = oneWatch();
    const calls: unknown[] = [];
    const listening = handOnEveryProjectMarker({} as StudioStart, STUDIO_MARKER_GLOBS, watch.watch, recordingLook(calls) as never, () => ['/w/one'], 40, undefined, async () => true);
    try {
      watch.emitter.fire(vscode.Uri.file('/w/one/pom.xml'));
      await wait(150);
      assert.strictEqual(calls.length, 1, `one pom.xml create gave ${calls.length} looks, not one`);
    } finally {
      listening.dispose();
    }
  });
});

suite('A folder created in the window is searched for the markers when the quiet period runs out', () => {
  const wait = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

  function oneWatch() {
    const emitter = new vscode.EventEmitter<vscode.Uri>();
    let made = 0;
    let disposed = 0;
    const watch = () => { made++; return { onDidCreate: emitter.event, dispose() { disposed++; emitter.dispose(); } }; };
    return { emitter, watch, made: () => made, disposed: () => disposed };
  }

  function recordingLook(calls: unknown[]) {
    return async (_s: StudioStart, _f: readonly string[], ask: unknown) => { calls.push(ask); return { kind: 'answers', why: 'test' } as never; };
  }

  test('a steady stream of creates under the quiet period gives its look within the ceiling, not after the stream ends', async () => {
    const watch = oneWatch();
    const calls: unknown[] = [];
    const listening = handOnEveryProjectMarker({} as StudioStart, ['**/pom.xml'], watch.watch, recordingLook(calls) as never, () => ['/w/one'], 40, 200, async () => true);
    try {
      const t0 = Date.now();
      watch.emitter.fire(vscode.Uri.file('/w/one/a/pom.xml'));
      let seenMid = -1;
      let i = 0;
      while (Date.now() - t0 < 800) {
        await wait(20);
        watch.emitter.fire(vscode.Uri.file(`/w/one/s/f${i++}`));
        if (seenMid < 0 && Date.now() - t0 >= 350) { seenMid = calls.length; }
      }
      assert.strictEqual(seenMid, 1, `by 350 ms into a steady stream the look had not come: ${seenMid} looks, not one`);
    } finally {
      listening.dispose();
    }
  });

  test('the ceiling is measured from the first create of a burst: a steady stream gives a look at about 200 ms, and the burst after it starts a new one', async () => {
    const watch = oneWatch();
    const calls: unknown[] = [];
    const listening = handOnEveryProjectMarker({} as StudioStart, ['**/pom.xml'], watch.watch, recordingLook(calls) as never, () => ['/w/one'], 40, 200, async () => true);
    try {
      const t0 = Date.now();
      watch.emitter.fire(vscode.Uri.file('/w/one/d/pom.xml'));
      let i = 0;
      let seenMid = -1;
      while (Date.now() - t0 < 800) {
        await wait(20);
        watch.emitter.fire(vscode.Uri.file(`/w/one/d/f${i++}`));
        if (seenMid < 0 && Date.now() - t0 >= 350) { seenMid = calls.length; }
      }
      await wait(250);
      assert.strictEqual(seenMid, 1, `by 350 ms the stream had ${seenMid} looks, not one`);
      assert.ok(calls.length >= 2, `the burst after the first ceiling did not start a new one: ${calls.length} looks in all`);
    } finally {
      listening.dispose();
    }
  });

  test('a folder create and a file create under it in one burst keep one pending path, the folder', async () => {
    const watch = oneWatch();
    const calls: unknown[] = [];
    const offered: string[] = [];
    const holdsMarker = async (p: string) => { offered.push(p); return false; };
    const listening = handOnEveryProjectMarker({} as StudioStart, ['**/pom.xml'], watch.watch, recordingLook(calls) as never, () => ['/w/one'], 40, undefined, holdsMarker);
    try {
      watch.emitter.fire(vscode.Uri.file('/w/one/s'));
      watch.emitter.fire(vscode.Uri.file('/w/one/s/a.txt'));
      await wait(150);
      assert.deepStrictEqual(offered, ['/w/one/s'], 'the file under the folder was offered, not only the folder');
      offered.length = 0;
      watch.emitter.fire(vscode.Uri.file('/w/one/t/u.txt'));
      watch.emitter.fire(vscode.Uri.file('/w/one/t'));
      await wait(150);
      assert.deepStrictEqual(offered, ['/w/one/t'], 'a file that arrived before its folder was not replaced by the folder');
    } finally {
      listening.dispose();
    }
  });

  test('a created file that is itself a marker gives one look without any folder create', async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'jawata-marker-file-'));
    try {
      fs.writeFileSync(path.join(root, 'pom.xml'), '<project/>');
      const watch = oneWatch();
      const calls: unknown[] = [];
      const listening = handOnEveryProjectMarker({} as StudioStart, ['**/pom.xml'], watch.watch, recordingLook(calls) as never, () => ['/w/one'], 40);
      try {
        watch.emitter.fire(vscode.Uri.file(path.join(root, 'pom.xml')));
        await wait(150);
        assert.strictEqual(calls.length, 1, `a created pom.xml gave ${calls.length} looks, not one`);
      } finally {
        listening.dispose();
      }
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  test('a marker create and a folder create in the same quiet period give exactly one look', async () => {
    const watch = oneWatch();
    const calls: unknown[] = [];
    const listening = handOnEveryProjectMarker({} as StudioStart, ['**/pom.xml'], watch.watch, recordingLook(calls) as never, () => ['/w/one'], 40, undefined, async () => true);
    try {
      watch.emitter.fire(vscode.Uri.file('/w/one/a/pom.xml'));
      watch.emitter.fire(vscode.Uri.file('/w/one/a'));
      await wait(150);
      assert.strictEqual(calls.length, 1, `a marker and a folder in one quiet period gave ${calls.length} looks, not one`);
    } finally {
      listening.dispose();
    }
  });

  test('a folder create whose folder holds no marker gives no look', async () => {
    const watch = oneWatch();
    const calls: unknown[] = [];
    const listening = handOnEveryProjectMarker({} as StudioStart, ['**/pom.xml'], watch.watch, recordingLook(calls) as never, () => ['/w/one'], 40, undefined, async () => false);
    try {
      watch.emitter.fire(vscode.Uri.file('/w/one/empty'));
      await wait(150);
      assert.strictEqual(calls.length, 0, `a folder create holding no marker gave ${calls.length} looks`);
    } finally {
      listening.dispose();
    }
  });

  test('a folder create inside a node_modules or .git path is not offered to the marker test', async () => {
    const watch = oneWatch();
    const calls: unknown[] = [];
    const offered: string[] = [];
    const holdsMarker = async (p: string) => { offered.push(p); return true; };
    const excluded = watcherExcluded({ '**/node_modules/*/**': true, '**/.git/objects/**': true });
    const listening = handOnEveryProjectMarker({} as StudioStart, ['**/pom.xml'], watch.watch, recordingLook(calls) as never, () => ['/w/one'], 40, undefined, holdsMarker, excluded);
    try {
      watch.emitter.fire(vscode.Uri.file('/w/one/node_modules/pkg'));
      watch.emitter.fire(vscode.Uri.file('/w/one/.git/objects'));
      await wait(150);
      assert.deepStrictEqual(offered, [], 'a folder inside node_modules or .git was offered to the marker test');
      assert.strictEqual(calls.length, 0, 'a folder inside node_modules or .git gave a look');
    } finally {
      listening.dispose();
    }
  });

  test('a create inside a folder the watcher excludes is not offered to the marker test, and gives no look', async () => {
    const watch = oneWatch();
    const calls: unknown[] = [];
    const offered: string[] = [];
    const holdsMarker = async (p: string) => { offered.push(p); return true; };
    const excluded = watcherExcluded({ '**/node_modules/*/**': true, '**/.git/objects/**': true });
    const listening = handOnEveryProjectMarker({} as StudioStart, ['**/pom.xml'], watch.watch, recordingLook(calls) as never, () => ['/w/one'], 40, undefined, holdsMarker, excluded);
    try {
      watch.emitter.fire(vscode.Uri.file('/w/one/node_modules/pkg'));
      watch.emitter.fire(vscode.Uri.file('/w/one/.git/objects'));
      await wait(150);
      assert.deepStrictEqual(offered, [], 'a create the watcher excludes was offered to the marker test');
      assert.strictEqual(calls.length, 0, 'a create the watcher excludes gave a look');
    } finally {
      listening.dispose();
    }
  });

  test('the excluded predicate decides the arrival: a path the watcher excludes is dropped even when no hand-written rule would drop it', async () => {
    const watch = oneWatch();
    const calls: unknown[] = [];
    const offered: string[] = [];
    const holdsMarker = async (p: string) => { offered.push(p); return true; };
    const excluded = watcherExcluded({ '**/build/**': true });
    const listening = handOnEveryProjectMarker({} as StudioStart, ['**/pom.xml'], watch.watch, recordingLook(calls) as never, () => ['/w/one'], 40, undefined, holdsMarker, excluded);
    try {
      watch.emitter.fire(vscode.Uri.file('/w/one/build/out'));
      await wait(150);
      assert.deepStrictEqual(offered, [], 'a create under build, which the watcher excludes, was offered to the marker test');
    } finally {
      listening.dispose();
    }
  });

  test('a dispose during the quiet period stops the pending look', async () => {
    const watch = oneWatch();
    const calls: unknown[] = [];
    const listening = handOnEveryProjectMarker({} as StudioStart, ['**/pom.xml'], watch.watch, recordingLook(calls) as never, () => ['/w/one'], 40, undefined, async () => true);
    watch.emitter.fire(vscode.Uri.file('/w/one/made'));
    listening.dispose();
    await wait(150);
    assert.strictEqual(calls.length, 0, 'a create fired before the dispose gave a look after it');
    assert.strictEqual(watch.disposed(), 1, 'dispose did not stop the watch');
  });

  test('a dispose during the asynchronous decision gives no look', async () => {
    const watch = oneWatch();
    const calls: unknown[] = [];
    const slowHolds = async () => { await wait(50); return true; };
    const listening = handOnEveryProjectMarker({} as StudioStart, ['**/pom.xml'], watch.watch, recordingLook(calls) as never, () => ['/w/one'], 40, undefined, slowHolds);
    watch.emitter.fire(vscode.Uri.file('/w/one/made'));
    await wait(60);
    listening.dispose();
    await wait(150);
    assert.strictEqual(calls.length, 0, 'a look followed a dispose made during the decision');
  });

  test('the one watch is made once for a non-empty list of markers, and not at all for an empty list', () => {
    const watch = oneWatch();
    const listeningEmpty = handOnEveryProjectMarker({} as StudioStart, [], watch.watch, recordingLook([]) as never, () => ['/w/one'], 40);
    listeningEmpty.dispose();
    assert.strictEqual(watch.made(), 0, 'an empty list of markers made a watch');
    const listening = handOnEveryProjectMarker({} as StudioStart, ['**/pom.xml', '**/build.gradle'], watch.watch, recordingLook([]) as never, () => ['/w/one'], 40);
    listening.dispose();
    assert.strictEqual(watch.made(), 1, `a non-empty list of markers made ${watch.made()} watches, not one`);
  });
  function fakeMarkerIo() {
    const dirs: Record<string, { name: string; isDirectory: boolean }[]> = {
      '/w/one/x': [{ name: 'build', isDirectory: true }],
      '/w/one/x/build': [{ name: 'pom.xml', isDirectory: false }],
    };
    return {
      stat: async (p: string) => {
        if (dirs[p] !== undefined) { return { isDirectory: () => true }; }
        throw new Error(`ENOENT ${p}`);
      },
      readdir: async (p: string) => {
        const entries = dirs[p];
        if (entries === undefined) { throw new Error(`ENOENT ${p}`); }
        return entries.map(e => ({ name: e.name, isDirectory: () => e.isDirectory }));
      },
    };
  }

  test('an exclusion given to the trigger reaches the marker search: a create whose only marker is under an excluded folder gives no look', async () => {
    const watch = oneWatch();
    const calls: unknown[] = [];
    const excluded = (p: string) => p === '/w/one/x/build';
    const holdsMarker = (p: string, m: readonly string[], options?: { excluded?: (fullPath: string) => boolean }) =>
      folderHoldsMarker(p, m, { ...options, io: fakeMarkerIo() });
    const listening = handOnEveryProjectMarker({} as StudioStart, ['**/pom.xml'], watch.watch, recordingLook(calls) as never, () => ['/w/one'], 40, undefined, holdsMarker, excluded);
    try {
      watch.emitter.fire(vscode.Uri.file('/w/one/x'));
      await wait(150);
      assert.strictEqual(calls.length, 0, `a marker under an excluded folder gave ${calls.length} looks, not none`);
    } finally {
      listening.dispose();
    }
  });

  test('with nothing excluded the same search finds the marker and gives exactly one look', async () => {
    const watch = oneWatch();
    const calls: unknown[] = [];
    const excluded = (_p: string) => false;
    const holdsMarker = (p: string, m: readonly string[], options?: { excluded?: (fullPath: string) => boolean }) =>
      folderHoldsMarker(p, m, { ...options, io: fakeMarkerIo() });
    const listening = handOnEveryProjectMarker({} as StudioStart, ['**/pom.xml'], watch.watch, recordingLook(calls) as never, () => ['/w/one'], 40, undefined, holdsMarker, excluded);
    try {
      watch.emitter.fire(vscode.Uri.file('/w/one/x'));
      await wait(150);
      assert.strictEqual(calls.length, 1, `a marker with nothing excluded gave ${calls.length} looks, not one`);
    } finally {
      listening.dispose();
    }
  });

  test('at most one decision is in flight: a burst that arrives while a look is deciding waits for that look to settle', async () => {
    const watch = oneWatch();
    const starts: number[] = [];
    const settled: number[] = [];
    const t0 = Date.now();
    const holdsMarker = async () => { starts.push(Date.now() - t0); await wait(200); return true; };
    const look = async () => { await wait(50); settled.push(Date.now() - t0); return { kind: 'answers', why: 'test' } as never; };
    const listening = handOnEveryProjectMarker({} as StudioStart, ['**/pom.xml'], watch.watch, look as never, () => ['/w/one'], 40, undefined, holdsMarker);
    try {
      watch.emitter.fire(vscode.Uri.file('/w/one/a'));
      await wait(100);
      watch.emitter.fire(vscode.Uri.file('/w/one/b'));
      await wait(800);
      assert.strictEqual(starts.length, 2, `${starts.length} holdsMarker calls, not two`);
      assert.strictEqual(settled.length, 2, `${settled.length} looks settled, not two`);
      assert.ok(starts[1] >= settled[0], `the second decision started at ${starts[1]} ms, before the first look settled at ${settled[0]} ms`);
    } finally {
      listening.dispose();
    }
  });

  test('a rejecting look does not stop the next burst: the burst fired 300 ms later is decided and gives its look, with no unhandled rejection', async () => {
    const watch = oneWatch();
    const looks: number[] = [];
    const unhandled: unknown[] = [];
    const onUnhandled = (reason: unknown) => { unhandled.push(reason); };
    process.on('unhandledRejection', onUnhandled);
    const look = async () => {
      looks.push(looks.length + 1);
      if (looks.length === 1) { throw new Error('the first look failed'); }
      return { kind: 'answers', why: 'test' } as never;
    };
    const listening = handOnEveryProjectMarker({} as StudioStart, ['**/pom.xml'], watch.watch, look as never, () => ['/w/one'], 40, undefined, async () => true);
    try {
      watch.emitter.fire(vscode.Uri.file('/w/one/a'));
      await wait(300);
      watch.emitter.fire(vscode.Uri.file('/w/one/b'));
      await wait(200);
      assert.strictEqual(looks.length, 2, `${looks.length} looks in all, not two`);
      assert.strictEqual(unhandled.length, 0, `${unhandled.length} unhandled rejections`);
    } finally {
      process.off('unhandledRejection', onUnhandled);
      listening.dispose();
    }
  });

  test('a dispose while the first decision is in flight, with a second burst pending, starts no later holdsMarker call and gives no look', async () => {
    const watch = oneWatch();
    const starts: number[] = [];
    const looks: unknown[] = [];
    const t0 = Date.now();
    const holdsMarker = async () => { starts.push(Date.now() - t0); await wait(200); return true; };
    const look = async () => { looks.push(true); return { kind: 'answers', why: 'test' } as never; };
    const listening = handOnEveryProjectMarker({} as StudioStart, ['**/pom.xml'], watch.watch, look as never, () => ['/w/one'], 40, undefined, holdsMarker);
    watch.emitter.fire(vscode.Uri.file('/w/one/a'));
    await wait(100);
    watch.emitter.fire(vscode.Uri.file('/w/one/b'));
    await wait(50);
    const disposeAt = Date.now() - t0;
    listening.dispose();
    await wait(400);
    const after = starts.filter(s => s > disposeAt);
    assert.strictEqual(after.length, 0, `${after.length} holdsMarker calls started after the dispose at ${disposeAt} ms`);
    assert.strictEqual(looks.length, 0, `${looks.length} looks came after the dispose`);
  });

  test('a burst of 6000 distinct paths gives at most 5000 offers to the marker test and exactly one look', async () => {
    const watch = oneWatch();
    const calls: unknown[] = [];
    const offered: string[] = [];
    const holdsMarker = async (p: string) => { offered.push(p); return false; };
    const listening = handOnEveryProjectMarker({} as StudioStart, ['**/pom.xml'], watch.watch, recordingLook(calls) as never, () => ['/w/one'], 40, undefined, holdsMarker);
    try {
      for (let i = 0; i < 6000; i++) { watch.emitter.fire(vscode.Uri.file(`/w/one/d${i}/f`)); }
      await wait(300);
      assert.ok(offered.length <= 5000, `${offered.length} offers, not at most 5000`);
      assert.strictEqual(calls.length, 1, `${calls.length} looks, not one`);
    } finally {
      listening.dispose();
    }
  });

  test('a burst of exactly 5000 distinct paths gives 5000 offers and no look', async () => {
    const watch = oneWatch();
    const calls: unknown[] = [];
    const offered: string[] = [];
    const holdsMarker = async (p: string) => { offered.push(p); return false; };
    const listening = handOnEveryProjectMarker({} as StudioStart, ['**/pom.xml'], watch.watch, recordingLook(calls) as never, () => ['/w/one'], 40, undefined, holdsMarker);
    try {
      for (let i = 0; i < 5000; i++) { watch.emitter.fire(vscode.Uri.file(`/w/one/d${i}/f`)); }
      await wait(300);
      assert.strictEqual(offered.length, 5000, `${offered.length} offers, not 5000`);
      assert.strictEqual(calls.length, 0, `${calls.length} looks, not none`);
    } finally {
      listening.dispose();
    }
  });

  test('after a burst of 6000 that gave one look, a later burst of 3 distinct paths is searched and gives no look when the search answers false', async () => {
    const watch = oneWatch();
    const calls: unknown[] = [];
    const offered: string[] = [];
    const holdsMarker = async (p: string) => { offered.push(p); return false; };
    const listening = handOnEveryProjectMarker({} as StudioStart, ['**/pom.xml'], watch.watch, recordingLook(calls) as never, () => ['/w/one'], 40, undefined, holdsMarker);
    try {
      for (let i = 0; i < 6000; i++) { watch.emitter.fire(vscode.Uri.file(`/w/one/d${i}/f`)); }
      await wait(300);
      offered.length = 0;
      for (let i = 0; i < 3; i++) { watch.emitter.fire(vscode.Uri.file(`/w/one/e${i}/f`)); }
      await wait(150);
      assert.strictEqual(offered.length, 3, `${offered.length} offers for the later burst, not 3`);
      assert.strictEqual(calls.length, 1, `${calls.length} looks in all, not one`);
    } finally {
      listening.dispose();
    }
  });

  test('an arrival under a pending path never counts toward the budget: 5000 distinct paths and 100 paths under them give 5000 offers and no look', async () => {
    const watch = oneWatch();
    const calls: unknown[] = [];
    const offered: string[] = [];
    const holdsMarker = async (p: string) => { offered.push(p); return false; };
    const listening = handOnEveryProjectMarker({} as StudioStart, ['**/pom.xml'], watch.watch, recordingLook(calls) as never, () => ['/w/one'], 40, undefined, holdsMarker);
    try {
      for (let i = 0; i < 5000; i++) { watch.emitter.fire(vscode.Uri.file(`/w/one/g${i}/f`)); }
      for (let j = 0; j < 100; j++) { watch.emitter.fire(vscode.Uri.file(`/w/one/g${j}/f/x`)); }
      await wait(300);
      assert.strictEqual(offered.length, 5000, `${offered.length} offers, not 5000`);
      assert.strictEqual(calls.length, 0, `${calls.length} looks, not none`);
    } finally {
      listening.dispose();
    }
  });
});

suite('A project marker that appears hands the window to the studio again', () => {
	function watches() {
		const emitter = new vscode.EventEmitter<vscode.Uri>();
		let made = 0;
		const watch = () => { made++; return { onDidCreate: emitter.event, dispose() { emitter.dispose(); } }; };
		return { emitter, watch, made: () => made };
	}

	function recordingLook(calls: { studio: unknown; folders: readonly string[]; ask: unknown }[]) {
		return async (studio: StudioStart, folders: readonly string[], ask: unknown) => {
			calls.push({ studio, folders, ask });
			return { kind: 'answers', why: 'test' } as never;
		};
	}

	const wait = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

	test('one pom.xml created in a folder of the window is handed once, with again and the window, after the quiet period', async () => {
		const watch = watches();
		const calls: { studio: unknown; folders: readonly string[]; ask: unknown }[] = [];
		const studio = {} as StudioStart;
		const listening = handOnEveryProjectMarker(studio, ['**/pom.xml'], watch.watch, recordingLook(calls) as never, () => ['/w/one'], 40, undefined, async () => true);
		try {
			assert.strictEqual(watch.made(), 1, 'no watch was made for the markers');
			watch.emitter.fire(vscode.Uri.file('/w/one/pom.xml'));
			await wait(10);
			assert.strictEqual(calls.length, 0, 'the look ran before the quiet period ended');
			await wait(150);
			assert.strictEqual(calls.length, 1, 'one pom.xml create did not give exactly one look');
			assert.strictEqual((calls[0].ask as { again?: boolean }).again, true, 'the look did not ask again (bug A)');
			assert.strictEqual((calls[0].ask as { window?: string }).window, windowName(), 'the look did not name this window');
			assert.deepStrictEqual([...calls[0].folders], ['/w/one'], 'the look did not get the window folders');
		} finally {
			listening.dispose();
		}
	});

	test('twenty marker creates in a burst give one look', async () => {
		const watch = watches();
		const calls: { studio: unknown; folders: readonly string[]; ask: unknown }[] = [];
		const listening = handOnEveryProjectMarker({} as StudioStart, ['**/pom.xml'], watch.watch, recordingLook(calls) as never, () => ['/w/one'], 40, undefined, async () => true);
		try {
			for (let i = 0; i < 20; i++) {
				watch.emitter.fire(vscode.Uri.file(`/w/one/m${i}/pom.xml`));
				await wait(5);
			}
			await wait(150);
			assert.strictEqual(calls.length, 1, `twenty creates in a burst gave ${calls.length} looks, not one`);
		} finally {
			listening.dispose();
		}
	});

	test('a create that holds no marker gives no look: the decision is taken from the disk, not from the glob', async () => {
		const watch = watches();
		const calls: { studio: unknown; folders: readonly string[]; ask: unknown }[] = [];
		const listening = handOnEveryProjectMarker({} as StudioStart, ['**/pom.xml'], watch.watch, recordingLook(calls) as never, () => ['/w/one'], 40, undefined, async () => false);
		try {
			watch.emitter.fire(vscode.Uri.file('/w/one/Foo.java'));
			await wait(150);
			assert.strictEqual(calls.length, 0, 'a create that holds no marker gave a look');
		} finally {
			listening.dispose();
		}
	});

	test('an empty list of markers makes no watch at all', () => {
		const watch = watches();
		const calls: { studio: unknown; folders: readonly string[]; ask: unknown }[] = [];
		const listening = handOnEveryProjectMarker({} as StudioStart, [], watch.watch, recordingLook(calls) as never, () => ['/w/one'], 40);
		try {
			assert.strictEqual(watch.made(), 0, 'a handoff without projectMarkers made a watch');
		} finally {
			listening.dispose();
		}
	});
});

suite('folderHoldsMarker finds a marker under a folder made in the window', () => {
  function tree(files: string[], dirs: string[] = []): string {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'jawata-holds-'));
    for (const d of dirs) { fs.mkdirSync(path.join(root, d), { recursive: true }); }
    for (const f of files) {
      fs.mkdirSync(path.dirname(path.join(root, f)), { recursive: true });
      fs.writeFileSync(path.join(root, f), '');
    }
    return root;
  }

  async function withTree(files: string[], dirs: string[], run: (root: string) => Promise<void>): Promise<void> {
    const root = tree(files, dirs);
    try { await run(root); } finally { fs.rmSync(root, { recursive: true, force: true }); }
  }

  test('a folder holding pom.xml at depth three is found for the glob **/pom.xml', async () => {
    await withTree(['c/a/b/pom.xml'], [], async root => {
      assert.strictEqual(await folderHoldsMarker(path.join(root, 'c'), ['**/pom.xml']), true, 'pom.xml at depth three was not found');
    });
  });

  test('a folder holding src/main/java is found for the glob **/src/main/java, the created folder being its parent', async () => {
    await withTree([], ['x/src/main/java'], async root => {
      assert.strictEqual(await folderHoldsMarker(path.join(root, 'x'), ['**/src/main/java']), true, 'src/main/java under the created folder was not found');
    });
  });

  test('a file named xpom.xml does not match the glob **/pom.xml', async () => {
    await withTree(['x/xpom.xml'], [], async root => {
      assert.strictEqual(await folderHoldsMarker(path.join(root, 'x'), ['**/pom.xml']), false, 'xpom.xml matched **/pom.xml');
    });
  });

  test('a pom.xml that sits only inside node_modules is not found', async () => {
    await withTree(['x/node_modules/pom.xml'], [], async root => {
      assert.strictEqual(await folderHoldsMarker(path.join(root, 'x'), ['**/pom.xml'], { excluded: watcherExcluded({ '**/node_modules/*/**': true }) }), false, 'a pom.xml inside node_modules was found');
    });
  });

  function fakeTree(dirs: Record<string, { folders?: string[]; files?: string[] }>, broken: string[] = []) {
    const reads: string[] = [];
    const isFile = (p: string) => {
      const parent = dirs[path.posix.dirname(p)];
      return parent !== undefined && (parent.files ?? []).includes(path.posix.basename(p));
    };
    const io = {
      stat: async (p: string) => {
        if (dirs[p] !== undefined) { return { isDirectory: () => true }; }
        if (isFile(p)) { return { isDirectory: () => false }; }
        throw new Error(`ENOENT ${p}`);
      },
      readdir: async (p: string) => {
        reads.push(p);
        if (broken.includes(p)) { throw new Error(`EACCES ${p}`); }
        const d = dirs[p];
        if (d === undefined) { throw new Error(`ENOENT ${p}`); }
        return [
          ...(d.folders ?? []).map(name => ({ name, isDirectory: () => true })),
          ...(d.files ?? []).map(name => ({ name, isDirectory: () => false })),
        ];
      },
    };
    return { io, reads };
  }

  test('a search of 20 000 empty files, past the budget, answers true and reads only a few folders', async () => {
    const dirs: Record<string, { folders?: string[]; files?: string[] }> = { '/r': { folders: Array.from({ length: 400 }, (_, i) => `d${i}`) } };
    for (let i = 0; i < 400; i++) { dirs[`/r/d${i}`] = { files: Array.from({ length: 50 }, (_, j) => `f${j}`) }; }
    const { io, reads } = fakeTree(dirs);
    const answer = await folderHoldsMarker('/r', ['**/pom.xml'], { io, budget: 1000, excluded: () => false });
    assert.strictEqual(answer, true, 'a search past the budget did not answer that a look is safe');
    assert.ok(reads.length < 40, `the search read ${reads.length} folders, not fewer than 40`);
  });

  test('a pom.xml listed at the top is found before any sub-folder is entered', async () => {
    const dirs: Record<string, { folders?: string[]; files?: string[] }> = { '/r': { folders: Array.from({ length: 50 }, (_, i) => `d${i}`), files: ['pom.xml'] } };
    for (let i = 0; i < 50; i++) { dirs[`/r/d${i}`] = {}; }
    const { io, reads } = fakeTree(dirs);
    const answer = await folderHoldsMarker('/r', ['**/pom.xml'], { io, excluded: () => false });
    assert.strictEqual(answer, true, 'the pom.xml at the top was not found');
    assert.strictEqual(reads.length, 1, `the search read ${reads.length} folders before the pom.xml, not one`);
  });

  test('a tree under the budget with no marker answers false, and a tree of exactly the budget answers true', async () => {
    const small = fakeTree({ '/r': { files: Array.from({ length: 30 }, (_, i) => `x${i}.txt`) } });
    assert.strictEqual(await folderHoldsMarker('/r', ['**/pom.xml'], { io: small.io, budget: 100, excluded: () => false }), false, 'a tree under the budget answered a look');
    const exact = fakeTree({ '/r': { files: Array.from({ length: 100 }, (_, i) => `x${i}.txt`) } });
    assert.strictEqual(await folderHoldsMarker('/r', ['**/pom.xml'], { io: exact.io, budget: 100, excluded: () => false }), true, 'a tree of exactly the budget did not answer a look');
  });

  test('watcherExcluded: only the patterns whose value is true exclude, a /** pattern also excludes its own folder', () => {
    const excluded = watcherExcluded({ '**/node_modules/*/**': true, '**/target': true, '**/.hg/store/**': false });
    assert.strictEqual(excluded('/w/one/node_modules/pkg/x.js'), true, 'a file under node_modules/pkg was not excluded');
    assert.strictEqual(excluded('/w/one/node_modules/pkg'), true, 'the folder node_modules/pkg itself was not excluded');
    assert.strictEqual(excluded('/w/one/a/b/target'), true, 'a target folder was not excluded');
    assert.strictEqual(excluded('/w/one/a/targets'), false, 'targets was excluded by the pattern for target');
    assert.strictEqual(excluded('/w/one/.hg/store/data'), false, 'a pattern with the value false excluded a path');
    assert.strictEqual(excluded('/w/one/pom.xml'), false, 'pom.xml was excluded');
  });

  test('a pom.xml inside a folder the watcher excludes is not found, and one beside it is', async () => {
    const excluded = watcherExcluded({ '**/target': true });
    const inside = fakeTree({ '/r': { folders: ['x'] }, '/r/x': { folders: ['target'] }, '/r/x/target': { files: ['pom.xml'] } });
    assert.strictEqual(await folderHoldsMarker('/r', ['**/pom.xml'], { io: inside.io, excluded }), false, 'a pom.xml inside an excluded folder was found');
    const beside = fakeTree({ '/r': { folders: ['x'] }, '/r/x': { folders: ['sub'] }, '/r/x/sub': { files: ['pom.xml'] } });
    assert.strictEqual(await folderHoldsMarker('/r', ['**/pom.xml'], { io: beside.io, excluded }), true, 'a pom.xml beside an excluded folder was not found');
  });

  test('a sub-folder that cannot be read is skipped, the search goes on, and a path that does not exist answers false', async () => {
    const tree = fakeTree({ '/r': { folders: ['bad', 'good'] }, '/r/good': { files: ['pom.xml'] } }, ['/r/bad']);
    assert.strictEqual(await folderHoldsMarker('/r', ['**/pom.xml'], { io: tree.io, excluded: () => false }), true, 'the search stopped at a folder it could not read');
    assert.strictEqual(await folderHoldsMarker('/nope', ['**/pom.xml'], { io: tree.io, excluded: () => false }), false, 'a path that does not exist held a marker');
  });

  test('a file that is itself a marker holds it, and a file that is not one, or a path that does not exist, holds none', async () => {
    await withTree(['pom.xml', 'notes.txt'], [], async root => {
      assert.strictEqual(await folderHoldsMarker(path.join(root, 'pom.xml'), ['**/pom.xml']), true, 'a file that is a marker was not found');
      assert.strictEqual(await folderHoldsMarker(path.join(root, 'notes.txt'), ['**/pom.xml']), false, 'a file that is no marker was found');
      assert.strictEqual(await folderHoldsMarker(path.join(root, 'missing'), ['**/pom.xml']), false, 'a path that does not exist held a marker');
    });
  });
});
