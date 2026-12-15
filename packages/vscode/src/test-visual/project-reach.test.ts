import * as assert from 'assert';
import { execFileSync } from 'child_process';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import * as vscode from 'vscode';
import { Devtools, pageWhere } from './devtools';
import { sessionWithTheRecord } from './project-record';

const pause = (milliseconds: number) => new Promise(r => setTimeout(r, milliseconds));
const windowOfTheRun = () => execFileSync('xdotool', ['search', '--onlyvisible', '--name', 'Extension Development Host']).toString().trim().split('\n')[0];

/** What is read off the page after it was scrolled to its end: the scroll's own numbers, and where the page's last element then ends in the window. */
interface AtTheEnd { scrolled: number; height: number; room: number; lastEnds: number; window: number; lastWords: string }

/** Scrolls the drawn project to its end and reads where its last element then is. */
const TO_THE_END = `(() => {
	const page = document.querySelector('.project-view');
	page.scrollTop = page.scrollHeight;
	const last = page.lastElementChild;
	return { scrolled: page.scrollTop, height: page.scrollHeight, room: page.clientHeight, lastEnds: last.getBoundingClientRect().bottom, window: window.innerHeight, lastWords: last.textContent.slice(0, 60) };
})()`;

/**
 * Visual, 28i R1.1 page repair cut 1: can the person reach everything the Jawata Project Manager draws, inside a category of the Explorer?
 * In a real VS Code window the page draws a recorded project that is longer than the category; it is scrolled to its end and its last
 * element must then lie inside the window, first as the page stands and then with a line the page says above the project (a command the
 * engine did not take), which takes room from it. The window is started with a debugging port (`.vscode-test.project-reach.mjs`).
 * Writes a picture of the page at its end and `project-reach.json` to JAWATA_REACH_OUT; it does nothing when the run does not ask for it.
 */
suite('Visual: everything the Jawata Project Manager draws can be reached', function () {
	this.timeout(240000);
	let folder: string | undefined;

	suiteTeardown(async () => {
		if (!process.env.JAWATA_REACH_OUT) { return; }
		await vscode.commands.executeCommand('jawataChat.disconnectAgent');
		await vscode.workspace.getConfiguration('jawataChat').update('agent', undefined, vscode.ConfigurationTarget.Global);
		if (folder) { fs.rmSync(folder, { recursive: true, force: true }); }
	});

	test('scrolled to its end, the page\'s last element is inside the window, with and without a line above the project', async function () {
		const out = process.env.JAWATA_REACH_OUT;
		if (!out) { this.skip(); }
		const port = Number(process.env.JAWATA_REACH_PORT ?? 9335);
		folder = fs.mkdtempSync(path.join(os.tmpdir(), 'jawata-project-reach-'));

		await vscode.commands.executeCommand('jawataChat.disconnectAgent');
		await vscode.workspace.getConfiguration('jawataChat').update('agent', {
			command: process.env.npm_node_execpath || 'node',
			args: [require.resolve('@jawata/acp-contract/replay'), sessionWithTheRecord(folder)],
		}, vscode.ConfigurationTarget.Global);
		await vscode.commands.executeCommand('jawataChat.connectAgent', 'agent');
		await vscode.commands.executeCommand('workbench.view.explorer');
		await vscode.commands.executeCommand('jawataChat.project.focus');
		await pause(6000);

		const devtools = await Devtools.open(port);
		try {
			const project = await pageWhere(devtools, `document.querySelector('.project-view')`);
			const inside = (at: AtTheEnd, when: string) => {
				assert.ok(at.height > at.room, `${when}: the project is longer than its category (${at.height} against ${at.room}), so there is something to scroll`);
				assert.ok(at.scrolled + at.room >= at.height - 1, `${when}: the page scrolls to its end (${at.scrolled} + ${at.room} of ${at.height})`);
				assert.ok(at.lastEnds <= at.window + 1, `${when}: the last element ends at ${at.lastEnds}, below the window's ${at.window}`);
			};

			const plain = await project.evaluate(TO_THE_END) as AtTheEnd;
			inside(plain, 'as the page stands');
			execFileSync('import', ['-window', windowOfTheRun(), path.join(out, 'project-reach-end.png')]);

			// a command the recorded engine does not take: the page says so in a line above the project
			await project.evaluate(`document.querySelector('.project-view').scrollTop = 0, document.querySelector('[data-role="mark"]').click(), 1`);
			await pause(2500);
			const line = await project.evaluate(`(document.querySelector('.project-note[role="status"]') || { textContent: null }).textContent`) as string | null;
			assert.ok(line, 'the page says in a line above the project that the command was not taken');
			const withLine = await project.evaluate(TO_THE_END) as AtTheEnd;
			inside(withLine, 'with a line above the project');
			execFileSync('import', ['-window', windowOfTheRun(), path.join(out, 'project-reach-end-with-line.png')]);

			fs.writeFileSync(path.join(out, 'project-reach.json'), `${JSON.stringify({ plain, line, withLine }, null, 1)}\n`);
		} finally { devtools.close(); }
	});
});
