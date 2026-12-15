import * as assert from 'assert';
import { execFileSync } from 'child_process';
import * as fs from 'fs';
import * as path from 'path';
import * as vscode from 'vscode';
import { Devtools, pageWhere } from './devtools';

const pause = (milliseconds: number) => new Promise(r => setTimeout(r, milliseconds));
const windowOfTheRun = () => execFileSync('xdotool', ['search', '--onlyvisible', '--name', 'Extension Development Host']).toString().trim().split('\n')[0];

/** The three prompts that wait, in the order they are sent. */
const WAITING = ['the first waiting prompt', 'the middle one, which is taken out', 'the last waiting prompt'];

/**
 * Visual, 28i R1.1 D25 (page repair P4, row 28i-UX-6): in a real VS Code window, while a turn runs, three prompts wait behind it, each
 * with a cross; a real mouse click on the cross of the middle one takes that one out and leaves the other two. The window is started
 * with a debugging port (`.vscode-test.queue-cross.mjs`), through which the page's lines are read and the cross is found; the agent is
 * a replay whose answer is slowed down, so the turn is still running while the pictures are taken. Writes two pictures and
 * `queue-cross.json` to JAWATA_QUEUE_OUT: evidence for a person to look at, and it does nothing when the run does not ask for it.
 */
suite('Visual: the cross on a waiting prompt (28i R1.1 D25)', function () {
	this.timeout(240000);

	suiteTeardown(async () => {
		if (!process.env.JAWATA_QUEUE_OUT) { return; }
		await vscode.commands.executeCommand('jawataChat.disconnectAgent');
		await vscode.workspace.getConfiguration('jawataChat').update('agent', undefined, vscode.ConfigurationTarget.Global);
	});

	test('three prompts wait behind a running turn, and the cross of the middle one takes it out', async function () {
		const out = process.env.JAWATA_QUEUE_OUT;
		if (!out) { this.skip(); }
		const port = Number(process.env.JAWATA_QUEUE_PORT ?? 9334);
		const shoot = (name: string) => execFileSync('import', ['-window', windowOfTheRun(), path.join(out, name)]);

		await vscode.commands.executeCommand('jawataChat.disconnectAgent');
		await vscode.workspace.getConfiguration('jawataChat').update('agent', {
			command: process.env.npm_node_execpath || 'node',
			args: [require.resolve('@jawata/acp-contract/replay'), require.resolve('@jawata/acp-contract/sessions/R1-jawata.jsonl')],
			// the recorded answer arrives over a minute, so its turn runs for as long as this look takes
			env: { JAWATA_REPLAY_PROMPT_PACE_MS: '30000' },
		}, vscode.ConfigurationTarget.Global);
		await vscode.commands.executeCommand('jawataChat.openChat');
		await vscode.commands.executeCommand('jawataChat.connectAgent', 'agent');
		await pause(8000);

		// the turn that runs; its end is not waited for
		void vscode.commands.executeCommand('jawataChat.sendPrompt', 'Reply with exactly the one word: done');
		await pause(3000);
		// sent the way a button outside the chat sends (the Jawata Project Manager's): by the chat's own command, while the turn runs
		for (const text of WAITING) { await vscode.commands.executeCommand('jawataChat.sendPrompt', text); }
		await pause(2000);

		const devtools = await Devtools.open(port);
		try {
			const chat = await pageWhere(devtools, `document.querySelector('.queue')`);
			const lines = () => chat.evaluate(`[...document.querySelectorAll('.queued .queued-text')].map(e => e.textContent)`) as Promise<string[]>;
			const crosses = () => chat.evaluate(`document.querySelectorAll('.queued .queued-drop').length`) as Promise<number>;

			const before = await lines();
			assert.deepStrictEqual(before, WAITING, 'the three prompts wait, in the order sent');
			assert.strictEqual(await crosses(), 3, 'each has its cross');
			shoot('queue-three-waiting.png');

			const cross = await chat.evaluate(`(() => { const r = document.querySelectorAll('.queued')[1].querySelector('.queued-drop').getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`) as { x: number; y: number };
			execFileSync('xdotool', ['mousemove', '--window', windowOfTheRun(), String(Math.round(chat.frame.x + cross.x)), String(Math.round(chat.frame.y + cross.y)), 'click', '1']);
			await pause(1500);

			const after = await lines();
			assert.deepStrictEqual(after, [WAITING[0], WAITING[2]], 'the middle one is gone and the other two are left');
			const running = await chat.evaluate(`document.querySelector('.send-stop-btn.stop') !== null`) as boolean;
			shoot('queue-middle-taken-out.png');
			fs.writeFileSync(path.join(out, 'queue-cross.json'), `${JSON.stringify({ before, after, turnStillRunning: running }, null, 1)}\n`);
			assert.strictEqual(running, true, 'the running turn was not stopped by the cross');
		} finally { devtools.close(); }
	});
});
