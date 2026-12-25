import * as assert from 'assert';
import * as fs from 'fs';
import * as path from 'path';
import * as vscode from 'vscode';
import { Devtools, pageWhere } from './devtools';

const pause = (milliseconds: number) => new Promise(r => setTimeout(r, milliseconds));

/** The page's own words: its whole body text, cut to the first 2000 characters for the record. */
const BODY_TEXT = `document.body.innerText`;

/** Clicks the Seats tab button of the screens view and answers whether it was found. */
const CLICK_SEATS = `(() => {
	const tab = [...document.querySelectorAll('button.tab')].find(b => b.textContent.trim() === 'Seats');
	if (!tab) { return false; }
	tab.click();
	return true;
})()`;

/**
 * Visual, 28l S7 e3: does the screens view, in an isolated editor window, read one answer from the page? The window is started by
 * screens-proof.sh against a stand-in studio, a stand-in door and a stand-in engine. The page's first call is the manager dashboard,
 * which the stand-in door answers with a project named standin-door-marker; the Seats tab's first call is the engine's seatsView, which
 * the stand-in engine answers with the line standin-engine-marker. Writes both booleans and the two page texts to screens-reach.json in
 * JAWATA_SCREENS_OUT; it does nothing when the run does not ask for it.
 */
suite('Visual: the screens view reads its answers from the stand-ins', function () {
	this.timeout(120000);

	test('the dashboard answer of the door shows on the page, and the engine answer shows on the Seats tab', async function () {
		const out = process.env.JAWATA_SCREENS_OUT;
		if (!out) { this.skip(); }
		const port = Number(process.env.JAWATA_SCREENS_PORT ?? 9336);

		await vscode.commands.executeCommand('workbench.view.explorer');
		await vscode.commands.executeCommand('jawataChat.screens.focus');
		await pause(8000);

		const devtools = await Devtools.open(port);
		try {
			const page = await pageWhere(devtools, `document.querySelector('.vscode-screens')`);
			const firstText = (await page.evaluate(BODY_TEXT)) as string;
			const doorAnswerShown = firstText.includes('standin-door-marker');

			const clicked = (await page.evaluate(CLICK_SEATS)) as boolean;
			assert.ok(clicked, 'the screens view has a Seats tab button');
			await pause(4000);
			const seatsText = (await page.evaluate(BODY_TEXT)) as string;
			const engineAnswerShown = seatsText.includes('standin-engine-marker');

			fs.writeFileSync(
				path.join(out, 'screens-reach.json'),
				`${JSON.stringify({
					doorAnswerShown,
					engineAnswerShown,
					firstText: firstText.slice(0, 2000),
					seatsText: seatsText.slice(0, 2000),
				}, null, 1)}\n`,
			);

			assert.equal(doorAnswerShown, true, 'the page shows the door dashboard answer (standin-door-marker)');
			assert.equal(engineAnswerShown, true, 'the Seats tab shows the engine answer (standin-engine-marker)');
		} finally { devtools.close(); }
	});
});
