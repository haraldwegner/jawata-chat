import * as assert from 'assert';
import * as vscode from 'vscode';
import { createMarkerWatch, handOnEveryProjectMarker, handOnEveryProjectMarkerOnce, lookAfterStudio, onEveryOutcome, windowName } from '../host/lookAfterStudio';
import type { StudioOutcome, StudioStart } from '../studio';

// jawata-studio src-tauri/src/manager_service.rs PROJECT_MARKERS, rendered by editor_launch.rs project_marker_globs, at b9ddc146
const STUDIO_MARKER_GLOBS = [
  '**/pom.xml', '**/build.gradle', '**/build.gradle.kts', '**/settings.gradle', '**/settings.gradle.kts', '**/src/main/java',
  '**/src/test/java', '**/.project', '**/.classpath', '**/META-INF/MANIFEST.MF', '**/plugin.xml', '**/feature.xml',
];

suite('The watch is installed once, from the first outcome that names markers', () => {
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

  test('a second outcome with markers after the watch is installed installs no second one', () => {
    const sub = capturedSubscription();
    const fake = fakeWatchOne();
    const listening = handOnEveryProjectMarkerOnce({} as StudioStart, sub.subscribe, fake.watchOne);
    try {
      sub.fire(outcomeOf(['**/pom.xml']));
      sub.fire(outcomeOf(['**/pom.xml', '**/build.gradle']));
      assert.strictEqual(fake.installed.length, 1, `a second outcome with markers installed a second watch (${fake.installed.length} in all)`);
    } finally {
      listening.dispose();
    }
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
  function fakeWatches() {
    const emitters: vscode.EventEmitter<vscode.Uri>[] = [];
    const made: string[] = [];
    const watch = (glob: string) => {
      made.push(glob);
      const emitter = new vscode.EventEmitter<vscode.Uri>();
      emitters.push(emitter);
      return { onDidCreate: emitter.event, dispose() { emitter.dispose(); } };
    };
    return { emitters, made, watch };
  }

  const wait = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

  test('the twelve globs reach the watcher factory unchanged, in order, with the create flag only', () => {
    const asked: { glob: string; create: boolean; change: boolean; del: boolean }[] = [];
    for (const glob of STUDIO_MARKER_GLOBS) {
      createMarkerWatch(glob, (g, create, change, del) => {
        asked.push({ glob: g, create, change, del });
        return { onDidCreate: new vscode.EventEmitter<vscode.Uri>().event, dispose() { /* nothing to stop */ } };
      });
    }
    assert.deepStrictEqual(asked.map(a => a.glob), STUDIO_MARKER_GLOBS, 'the factory was not asked with the globs as they are');
    assert.ok(asked.every(a => a.create === false && a.change === true && a.del === true), 'the flags are not false, true, true');
    assert.ok(asked.every(a => !a.glob.startsWith('**/**/')), 'a glob was wrapped a second time');
  });

  test('one pom.xml create through the first glob gives exactly one look after the quiet period', async () => {
    const { emitters, watch } = fakeWatches();
    const calls: unknown[] = [];
    const look = async (_s: StudioStart, _f: readonly string[], _ask: unknown) => { calls.push(_ask); return { kind: 'answers', why: 'test' } as never; };
    const listening = handOnEveryProjectMarker({} as StudioStart, STUDIO_MARKER_GLOBS, watch, look as never, () => ['/w/one'], 40);
    try {
      emitters[0].fire(vscode.Uri.file('/w/one/pom.xml'));
      await wait(150);
      assert.strictEqual(calls.length, 1, `one pom.xml create gave ${calls.length} looks, not one`);
    } finally {
      listening.dispose();
    }
  });

  test('one create of the folder src/main/java through its glob gives exactly one look', async () => {
    const { emitters, watch } = fakeWatches();
    const calls: unknown[] = [];
    const look = async (_s: StudioStart, _f: readonly string[], _ask: unknown) => { calls.push(_ask); return { kind: 'answers', why: 'test' } as never; };
    const listening = handOnEveryProjectMarker({} as StudioStart, STUDIO_MARKER_GLOBS, watch, look as never, () => ['/w/one'], 40);
    try {
      emitters[STUDIO_MARKER_GLOBS.indexOf('**/src/main/java')].fire(vscode.Uri.file('/w/one/src/main/java'));
      await wait(150);
      assert.strictEqual(calls.length, 1, `a create of the folder src/main/java gave ${calls.length} looks, not one`);
    } finally {
      listening.dispose();
    }
  });
});

suite('A project marker that appears hands the window to the studio again', () => {
	function watches() {
		const emitters: vscode.EventEmitter<vscode.Uri>[] = [];
		const made: string[] = [];
		const watch = (marker: string) => {
			made.push(marker);
			const emitter = new vscode.EventEmitter<vscode.Uri>();
			emitters.push(emitter);
			return { onDidCreate: emitter.event, dispose() { emitter.dispose(); } };
		};
		return { emitters, made, watch };
	}

	function recordingLook(calls: { studio: unknown; folders: readonly string[]; ask: unknown }[]) {
		return async (studio: StudioStart, folders: readonly string[], ask: unknown) => {
			calls.push({ studio, folders, ask });
			return { kind: 'answers', why: 'test' } as never;
		};
	}

	const wait = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

	test('one pom.xml created in a folder of the window is handed once, with again and the window, after the quiet period', async () => {
		const { emitters, watch } = watches();
		const calls: { studio: unknown; folders: readonly string[]; ask: unknown }[] = [];
		const studio = {} as StudioStart;
		const listening = handOnEveryProjectMarker(studio, ['**/pom.xml'], watch, recordingLook(calls) as never, () => ['/w/one'], 40);
		try {
			assert.strictEqual(emitters.length, 1, 'no watcher was made for the marker');
				emitters[0].fire(vscode.Uri.file('/w/one/pom.xml'));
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
		const { emitters, watch } = watches();
		const calls: { studio: unknown; folders: readonly string[]; ask: unknown }[] = [];
		const listening = handOnEveryProjectMarker({} as StudioStart, ['**/pom.xml'], watch, recordingLook(calls) as never, () => ['/w/one'], 40);
		try {
			assert.strictEqual(emitters.length, 1, 'no watcher was made for the marker');
				for (let i = 0; i < 20; i++) {
				emitters[0].fire(vscode.Uri.file(`/w/one/m${i}/pom.xml`));
				await wait(5);
			}
			await wait(150);
			assert.strictEqual(calls.length, 1, `twenty creates in a burst gave ${calls.length} looks, not one`);
		} finally {
			listening.dispose();
		}
	});

	test('a create on the watch of a listed glob gives a look: the glob alone selects what is watched', async () => {
		const { emitters, watch } = watches();
		const calls: { studio: unknown; folders: readonly string[]; ask: unknown }[] = [];
		const listening = handOnEveryProjectMarker({} as StudioStart, ['**/pom.xml'], watch, recordingLook(calls) as never, () => ['/w/one'], 40);
		try {
			assert.strictEqual(emitters.length, 1, 'no watcher was made for the marker');
				emitters[0].fire(vscode.Uri.file('/w/one/Foo.java'));
			await wait(150);
			assert.strictEqual(calls.length, 1, 'a create on the watch of a listed glob gave no look');
		} finally {
			listening.dispose();
		}
	});

	test('an empty list of markers makes no watcher at all', async () => {
		const { made, watch } = watches();
		const calls: { studio: unknown; folders: readonly string[]; ask: unknown }[] = [];
		const listening = handOnEveryProjectMarker({} as StudioStart, [], watch, recordingLook(calls) as never, () => ['/w/one'], 40);
		try {
			assert.deepStrictEqual(made, [], 'a handoff without projectMarkers made a watcher');
		} finally {
			listening.dispose();
		}
	});
});
