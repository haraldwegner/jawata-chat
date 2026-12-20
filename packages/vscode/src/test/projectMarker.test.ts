import * as assert from 'assert';
import * as vscode from 'vscode';
import { handOnEveryProjectMarker, windowName } from '../host/lookAfterStudio';
import type { StudioStart } from '../studio';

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
		const listening = handOnEveryProjectMarker(studio, ['pom.xml'], watch, recordingLook(calls) as never, () => ['/w/one'], 40);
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
		const listening = handOnEveryProjectMarker({} as StudioStart, ['pom.xml'], watch, recordingLook(calls) as never, () => ['/w/one'], 40);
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

	test('a created .java file is not a marker and gives no look', async () => {
		const { emitters, watch } = watches();
		const calls: { studio: unknown; folders: readonly string[]; ask: unknown }[] = [];
		const listening = handOnEveryProjectMarker({} as StudioStart, ['pom.xml'], watch, recordingLook(calls) as never, () => ['/w/one'], 40);
		try {
			assert.strictEqual(emitters.length, 1, 'no watcher was made for the marker');
				emitters[0].fire(vscode.Uri.file('/w/one/Foo.java'));
			await wait(150);
			assert.strictEqual(calls.length, 0, 'a created .java file gave a look');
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
