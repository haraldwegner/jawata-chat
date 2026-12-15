import * as assert from 'assert';
import { execFileSync } from 'child_process';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import * as vscode from 'vscode';

const pause = (milliseconds: number) => new Promise(r => setTimeout(r, milliseconds));

const windowOfTheRun = () => execFileSync('xdotool', ['search', '--onlyvisible', '--name', 'Extension Development Host']).toString().trim().split('\n')[0];
const shoot = (name: string) => execFileSync('import', ['-window', windowOfTheRun(), path.join(process.env.JAWATA_VISUAL_OUT!, name)]);

/** The project record the page is to draw: the one the page's own tests draw, with sprints, stages and audits in it. */
const RECORD = path.join(__dirname, '..', '..', '..', 'project-view', 'test', 'fixtures', 'stages-28h-bugfixes.json');

/** The Explorer's own categories that are put away for the picture, so the Project Manager has the room; each is brought back after it. */
const PUT_AWAY = ['workbench.explorer.emptyView', 'outline', 'timeline'];

/**
 * A recorded session of the engine with the project record's answer added to it, in a folder of its own: the page asks the engine for
 * `_jawata/project/snapshot`, which no recording holds. The answer is there several times, once for each time the page may ask.
 */
function sessionWithTheRecord(folder: string): string {
	const recorded = fs.readFileSync(require.resolve('@jawata/acp-contract/sessions/R1-jawata.jsonl'), 'utf8').trim().split('\n');
	const record: unknown = JSON.parse(fs.readFileSync(RECORD, 'utf8'));
	const asked = Array.from({ length: 8 }, (_, i) => [
		JSON.stringify({ dir: 'send', msg: { jsonrpc: '2.0', id: 900 + i, method: '_jawata/project/snapshot' } }),
		JSON.stringify({ dir: 'recv', msg: { jsonrpc: '2.0', id: 900 + i, result: record } }),
	]).flat();
	const file = path.join(folder, 'session.jsonl');
	fs.writeFileSync(file, `${[...recorded, ...asked].join('\n')}\n`);
	return file;
}

/**
 * Visual: the Jawata Project Manager's page with the chat's stylesheet, in the dark and in the light theme (28i R1.1 page repair P2, row
 * 28i-UX-2), screenshotted to JAWATA_VISUAL_OUT for a person to look at: evidence, not a gate. The agent is a replay of a recorded session
 * that also answers the project record; nothing is sent to it but the page's own reading.
 */
suite('Visual: the look of the Jawata Project Manager', () => {
	let folder: string | undefined;
	const putAway: string[] = [];

	suiteTeardown(async () => {
		for (const view of putAway) { await vscode.commands.executeCommand(`${view}.toggleVisibility`); }
		await vscode.workspace.getConfiguration('workbench').update('colorTheme', undefined, vscode.ConfigurationTarget.Global);
		await vscode.commands.executeCommand('jawataChat.disconnectAgent');
		await vscode.workspace.getConfiguration('jawataChat').update('agent', undefined, vscode.ConfigurationTarget.Global);
		if (folder) { fs.rmSync(folder, { recursive: true, force: true }); }
	});

	test('the page in the dark theme and in the light theme', async () => {
		assert.ok(process.env.JAWATA_VISUAL_OUT, 'JAWATA_VISUAL_OUT is set');
		folder = fs.mkdtempSync(path.join(os.tmpdir(), 'jawata-project-look-'));
		await vscode.commands.executeCommand('jawataChat.disconnectAgent');
		await vscode.workspace.getConfiguration('jawataChat').update('agent', {
			command: process.env.npm_node_execpath || 'node',
			args: [require.resolve('@jawata/acp-contract/replay'), sessionWithTheRecord(folder)],
		}, vscode.ConfigurationTarget.Global);
		await vscode.commands.executeCommand('jawataChat.connectAgent', 'agent');

		await vscode.commands.executeCommand('workbench.view.explorer');
		for (const view of PUT_AWAY) {
			try { await vscode.commands.executeCommand(`${view}.toggleVisibility`); putAway.push(view); } catch { /* this editor has no such category: nothing to put away */ }
		}
		await vscode.commands.executeCommand('jawataChat.project.focus');

		await vscode.workspace.getConfiguration('workbench').update('colorTheme', 'Dark 2026', vscode.ConfigurationTarget.Global);
		await pause(5 * 1000);
		shoot('project-look-dark.png');

		await vscode.workspace.getConfiguration('workbench').update('colorTheme', 'Light 2026', vscode.ConfigurationTarget.Global);
		await pause(3 * 1000);
		shoot('project-look-light.png');
	});
});
