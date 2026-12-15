import * as assert from 'assert';
import * as fs from 'fs';
import * as path from 'path';
import { THEME_INPUTS, themeCss } from '../ui/theme';

/**
 * The view reads neutral theme inputs (`--jc-host-*`) and names no editor variable; the extension is the one that says which
 * editor variable each input is. Both ways: an input the view reads has a mapping, and a mapping is an input the view reads.
 */
suite('The editor supplies exactly the theme inputs the view reads', () => {
	const bundle = fs.readFileSync(path.join(__dirname, '..', '..', 'dist', 'webview.js'), 'utf8');
	const read = [...new Set(bundle.match(/--jc-host-[a-z-]+/g) ?? [])].sort();

	test('every input the built view reads is set, and every input set is read', () => {
		assert.ok(read.length > 10, 'the view reads its theme inputs');
		assert.deepStrictEqual([...THEME_INPUTS].sort(), read);
	});

	test('each is set from an editor variable, and the built view names none of them', () => {
		for (const input of THEME_INPUTS) { assert.match(themeCss(), new RegExp(`${input}: var\\(--vscode-[A-Za-z-]+\\);`), input); }
		assert.ok(!/--vscode-/.test(bundle), 'the built view names an editor theme variable');
	});

	test('the Jawata Project Manager\'s page reads the editor\'s colours too, only inputs the editor sets, and names no editor variable (ledger 28i-UX-2: it read none)', () => {
		const project = fs.readFileSync(path.join(__dirname, '..', '..', 'dist', 'project-webview.js'), 'utf8');
		const readByProject = [...new Set(project.match(/--jc-host-[a-z-]+/g) ?? [])].sort();
		assert.ok(readByProject.length > 10, `the project page reads ${readByProject.length} theme inputs`);
		assert.deepStrictEqual(readByProject.filter(input => !THEME_INPUTS.includes(input)), [], 'an input the project page reads is not set by the editor');
		assert.ok(!/--vscode-/.test(project), 'the built project page names an editor theme variable');
	});

	/** Which editor variable each input is, written down once more on purpose (ledger 28i-C19-6): a mapping changed is a decision, not a slip. */
	const EXPECTED: Record<string, string> = {
		font: '--vscode-font-family', size: '--vscode-font-size', mono: '--vscode-editor-font-family',
		text: '--vscode-foreground', ground: '--vscode-sideBar-background', raised: '--vscode-editorWidget-background',
		edge: '--vscode-panel-border', muted: '--vscode-descriptionForeground', page: '--vscode-editor-background', field: '--vscode-input-background', 'field-text': '--vscode-input-foreground',
		accent: '--vscode-button-background', 'on-accent': '--vscode-button-foreground',
		mine: '--vscode-button-secondaryBackground', 'mine-text': '--vscode-button-secondaryForeground',
		ok: '--vscode-testing-iconPassed', bad: '--vscode-errorForeground', warn: '--vscode-editorWarning-foreground',
		link: '--vscode-textLink-foreground',
	};

	test('each input is set from the editor variable of its meaning', () => {
		const set = Object.fromEntries([...themeCss().matchAll(/--jc-host-([a-z-]+): var\((--vscode-[A-Za-z-]+)\);/g)].map(m => [m[1], m[2]]));
		assert.deepStrictEqual(set, EXPECTED);
	});
});
