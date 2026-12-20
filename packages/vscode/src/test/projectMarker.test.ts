import * as assert from 'assert';
import * as vscode from 'vscode';
import { createMarkerWatch, handOnEveryProjectMarker, windowName } from '../host/lookAfterStudio';
import type { StudioStart } from '../studio';

// jawata-studio src-tauri/src/manager_service.rs PROJECT_MARKERS, rendered by editor_launch.rs project_marker_globs, at b9ddc146
const STUDIO_MARKER_GLOBS = [
  '**/pom.xml', '**/build.gradle', '**/build.gradle.kts', '**/settings.gradle', '**/settings.gradle.kts', '**/src/main/java',
  '**/src/test/java', '**/.project', '**/.classpath', '**/META-INF/MANIFEST.MF', '**/plugin.xml', '**/feature.xml',
];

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
