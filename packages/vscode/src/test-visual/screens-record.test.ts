import * as assert from 'assert';
import * as fs from 'fs';
import * as path from 'path';
import * as vscode from 'vscode';
import { Devtools, pageWhere } from './devtools';
import { PORT_CALLS, PORT_EVENTS } from '@jawata/screens-port';
import { createScreensAdapter } from '../host/screensAdapter';
import { replayStudioCalls, type ReplayIo, type ReplayRouter } from './screensReplay';
import type { JawataChatApi } from '../extension';

const pause = (milliseconds: number) => new Promise(r => setTimeout(r, milliseconds));

/** The tab buttons of the screens page, in the order they are clicked (App.svelte lines 458 to 510). */
const TABS = ['Dashboard', 'Memory', 'Reporting', 'Seats', 'Workflow', 'Settings', 'Help'];

/** Clicks the tab button whose text is the given one and answers whether it was found. */
const clickTab = (text: string): string => `(() => {
	const tab = [...document.querySelectorAll('button.tab')].find(b => b.textContent.trim() === ${JSON.stringify(text)});
	if (!tab) { return false; }
	tab.click();
	return true;
})()`;

suite('Visual: the screens view records its answers against the real engine and door', function () {
	this.timeout(240000);

	test('every tab of the page is clicked and the recorder file names the dashboard and the seats answers', async function () {
		const out = process.env.JAWATA_SCREENS_OUT;
		if (!out) { this.skip(); }
		const recordFile = process.env.JAWATA_SCREENS_RECORD ?? '';

		await vscode.commands.executeCommand('workbench.view.explorer');
		await vscode.commands.executeCommand('jawataChat.screens.focus');
		await pause(8000);

		const devtools = await Devtools.open(9336);
		const tabsClicked: string[] = [];
		try {
			const page = await pageWhere(devtools, `document.querySelector('.vscode-screens')`);
			for (const tab of TABS) {
				const clicked = (await page.evaluate(clickTab(tab))) as boolean;
				assert.ok(clicked, `the screens page has no tab button named ${tab}`);
				tabsClicked.push(tab);
				await pause(5000);
			}
			await pause(5000);
		} finally { devtools.close(); }

		const fixtures = process.env.JAWATA_SCREENS_FIXTURES ?? '';
		if (fixtures) {
			const api = await vscode.extensions.getExtension<JawataChatApi>('jawata.jawata-chat')!.activate();
			const replayIo: ReplayIo = {
				readFile: file => fs.readFileSync(file, 'utf8'),
				listJsonFiles: folder => fs.readdirSync(folder).filter(f => f.endsWith('.json')),
				makeDir: folder => fs.mkdirSync(folder, { recursive: true }),
				writeFile: (file, text) => fs.writeFileSync(file, text),
			};
			const router = createScreensAdapter({ calls: PORT_CALLS, events: PORT_EVENTS }, api.screensOwners).port as unknown as ReplayRouter;
			const studioAnswers = fs.readFileSync(process.env.JAWATA_SCREENS_STUDIO_ANSWERS ?? '/tmp/live-screens-answers.json', 'utf8');
			await replayStudioCalls(router, studioAnswers, fixtures, recordFile, replayIo);
		}

		assert.ok(recordFile && fs.existsSync(recordFile) && fs.statSync(recordFile).size > 0, `the recorder file is absent or empty: ${recordFile}`);
		const record = JSON.parse(fs.readFileSync(recordFile, 'utf8')) as Record<string, unknown>;
		const recordedCalls = Object.keys(record).sort();
		fs.writeFileSync(
			path.join(out, 'screens-record.json'),
			`${JSON.stringify({ tabsClicked, recordedCalls, recordedCount: recordedCalls.length }, null, 1)}\n`,
		);

		assert.ok(recordedCalls.includes('getDashboard'), 'the recorder file names no getDashboard call');
		assert.ok(recordedCalls.includes('seatsView'), 'the recorder file names no seatsView call');
	});
});
