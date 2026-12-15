import * as assert from 'assert';

const pause = (milliseconds: number) => new Promise(r => setTimeout(r, milliseconds));

/**
 * The Chrome DevTools Protocol over the debugging port a test window was started with, as far as a look into one of the chat's pages
 * needs it: a visual test reads the page through it and finds where on the screen an element is, so a real mouse can click it.
 * (The keystroke and the Up-and-Down measurements, z16 and z65, carry their own copy from before this file was there.)
 */
export class Devtools {
	private next = 1;
	private readonly waiting = new Map<number, { ok: (value: any) => void; fail: (error: Error) => void }>();
	readonly events: { method: string; params: any; sessionId?: string }[] = [];

	private constructor(private readonly socket: WebSocket) {
		socket.onmessage = event => {
			const message = JSON.parse(String(event.data));
			if (message.id !== undefined) {
				const call = this.waiting.get(message.id);
				this.waiting.delete(message.id);
				if (message.error) { call?.fail(new Error(`${message.error.message}`)); } else { call?.ok(message.result); }
			} else { this.events.push(message); }
		};
	}

	static async open(port: number): Promise<Devtools> {
		const version = await (await fetch(`http://127.0.0.1:${port}/json/version`)).json() as { webSocketDebuggerUrl: string };
		const socket = new WebSocket(version.webSocketDebuggerUrl);
		await new Promise<void>((ok, fail) => { socket.onopen = () => ok(); socket.onerror = () => fail(new Error('the debugging port did not open')); });
		return new Devtools(socket);
	}

	call(method: string, params: object = {}, sessionId?: string): Promise<any> {
		const id = this.next++;
		return new Promise((ok, fail) => {
			this.waiting.set(id, { ok, fail });
			this.socket.send(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) }));
		});
	}

	close(): void { this.socket.close(); }
}

/** One of the chat's pages in the test window: how to ask it something, and where its frame is in the window. */
export interface PageInWindow {
	/** Evaluates an expression in the page and returns its value. */
	evaluate(expression: string): Promise<any>;
	/** The top left corner of the page's frame in the window, to which a place inside the page is added for the mouse. */
	frame: { x: number; y: number };
}

/**
 * The webview page in which `probe` (an expression) is true, with its place in the window. A webview's page runs in a frame of its own
 * inside the webview's target, so each execution context of each webview is asked.
 */
export async function pageWhere(devtools: Devtools, probe: string): Promise<PageInWindow> {
	const { targetInfos } = await devtools.call('Target.getTargets');
	let found: { sessionId: string; contextId: number; url: string } | undefined;
	for (const target of targetInfos.filter((t: any) => String(t.url).startsWith('vscode-webview://'))) {
		const { sessionId } = await devtools.call('Target.attachToTarget', { targetId: target.targetId, flatten: true });
		const before = devtools.events.length;
		await devtools.call('Runtime.enable', {}, sessionId);
		await pause(300);
		const contexts = devtools.events.slice(before).filter(e => e.sessionId === sessionId && e.method === 'Runtime.executionContextCreated').map(e => e.params.context.id as number);
		for (const contextId of contexts) {
			const asked = await devtools.call('Runtime.evaluate', { contextId, returnByValue: true, expression: `(${probe}) ? 1 : -1` }, sessionId).catch(() => undefined);
			if (asked && asked.result?.value === 1) { found = { sessionId, contextId, url: target.url }; }
		}
	}
	assert.ok(found, `no webview page of the window answers: ${probe}`);
	const page = found;
	const workbench = targetInfos.find((t: any) => t.type === 'page' && String(t.url).includes('workbench'));
	assert.ok(workbench, 'the workbench page was not found');
	const workbenchSession = (await devtools.call('Target.attachToTarget', { targetId: workbench.targetId, flatten: true })).sessionId;
	const frame = (await devtools.call('Runtime.evaluate', { returnByValue: true, expression: `(() => { const f = [...document.querySelectorAll('iframe.webview')].find(f => f.src === ${JSON.stringify(page.url)}); const r = f && f.getBoundingClientRect(); return r ? { x: r.x, y: r.y } : null; })()` }, workbenchSession)).result.value;
	assert.ok(frame, 'the page\'s webview was not found in the workbench page');
	return {
		frame,
		evaluate: async (expression: string) => {
			const answer = await devtools.call('Runtime.evaluate', { contextId: page.contextId, returnByValue: true, awaitPromise: true, expression }, page.sessionId);
			if (answer.exceptionDetails) { throw new Error(JSON.stringify(answer.exceptionDetails)); }
			return answer.result.value;
		},
	};
}
