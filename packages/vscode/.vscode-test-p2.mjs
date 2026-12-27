import { defineConfig } from '@vscode/test-cli';

/**
 * P2 of interim cut B1: the two editor windows of the proof, run one after the other by packages/vscode/p2/p2-proof.sh
 * (`--config .vscode-test-p2.mjs --label w1`, then `--label w2`). Not part of `npm test`: this file is only read with --config.
 * Every value the window needs comes from the environment the script gives it (P2_*), so nothing here names a folder of the owner's.
 * The editor is the one already cached under .vscode-test (P2_EDITOR_VERSION, default 1.148.0), so nothing is downloaded; its profile and extensions are folders
 * of the proof's scratch root; the window's folder is the workspace folder.
 */
const shared = {
	files: 'out/test-p2/**/*.test.js',
	mocha: { timeout: 240000 },
	version: process.env.P2_EDITOR_VERSION ?? '1.148.0',
	launchArgs: [
		'--user-data-dir', process.env.P2_USER_DATA,
		'--extensions-dir', process.env.P2_EXTENSIONS,
		'--no-sandbox',
		'--disable-gpu',
		'--disable-workspace-trust',
		'--skip-release-notes',
		'--skip-welcome',
	],
	env: {
		JAWATA_CHAT_CONNECT_AT_START: '1',
		P2_ROOT: process.env.P2_ROOT,
		P2_PROMPT: process.env.P2_PROMPT,
		P2_PICTURE_DIR: process.env.P2_PICTURE_DIR,
	},
};

export default defineConfig([
	{ ...shared, label: 'w1', workspaceFolder: process.env.P2_W1_FOLDER, env: { ...shared.env, P2_CASE: 'w1' } },
	{ ...shared, label: 'w2', workspaceFolder: process.env.P2_W2_FOLDER, env: { ...shared.env, P2_CASE: 'w2' } },
]);
