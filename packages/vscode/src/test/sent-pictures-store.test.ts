import * as assert from 'assert';
import { SentPicturesState } from '../host/vscodeHost';

/** A memento that keeps what is written in memory, as the extension's global state keeps it for the window's run. */
function memento() {
	const kept = new Map<string, unknown>();
	return {
		kept,
		get<T>(key: string, fallback: T): T { return kept.has(key) ? kept.get(key) as T : fallback; },
		update(key: string, value: unknown): PromiseLike<void> { kept.set(key, JSON.parse(JSON.stringify(value))); return Promise.resolve(); },
	};
}

suite('The sentPictures store in the global state', () => {
	test('keeps at most 200 sessions: the 201st saved drops the oldest, and the stored value holds only numbers', () => {
		const state = memento();
		const store = new SentPicturesState(state);
		for (let i = 0; i < 201; i++) { store.save(`s${i}`, [0, i % 5]); }
		const stored = state.kept.get('jawataChat.sentPictures') as Record<string, unknown>;
		assert.strictEqual(Object.keys(stored).length, 200);
		assert.deepStrictEqual(store.load('s0'), [], 'the oldest session is dropped');
		assert.deepStrictEqual(store.load('s1'), [0, 1]);
		assert.deepStrictEqual(store.load('s200'), [0, 0]);
		assert.ok(Object.values(stored).every(v => Array.isArray(v) && v.every(n => typeof n === 'number')), 'the stored value holds numbers only');
	});
});
