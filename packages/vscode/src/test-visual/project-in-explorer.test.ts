import * as assert from 'assert';
import { execFileSync } from 'child_process';
import * as path from 'path';
import * as vscode from 'vscode';

const pause = (milliseconds: number) => new Promise(r => setTimeout(r, milliseconds));

/**
 * Visual: the Jawata Project Manager as a category of the Explorer (28i R1.1, row 28i-UX-1), screenshotted to JAWATA_VISUAL_OUT for a
 * person to look at: evidence, not a gate. The picture is to show the category among the Explorer's own and no icon of the Project
 * Manager in the activity bar. What the page itself draws depends on the engine this window reaches and is not this picture's subject.
 */
suite('Visual: the Jawata Project Manager in the Explorer', () => {
	test('the category is on screen in the Explorer', async () => {
		const out = process.env.JAWATA_VISUAL_OUT;
		assert.ok(out, 'JAWATA_VISUAL_OUT is set');
		await vscode.commands.executeCommand('workbench.view.explorer');
		await vscode.commands.executeCommand('jawataChat.project.focus');
		await pause(3 * 1000);

		// no window is activated first: a virtual display has no window manager to ask, and the run has one window
		const win = execFileSync('xdotool', ['search', '--onlyvisible', '--name', 'Extension Development Host']).toString().trim().split('\n')[0];
		execFileSync('import', ['-window', win, path.join(out, 'project-in-explorer.png')]);
	});
});
