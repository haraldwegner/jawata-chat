import { defineConfig } from '@vscode/test-cli';

// The C++ D5 smoke of sprint 35a S6, a named run and not part of npm test or any suite: packages/vscode-java/cpp-smoke.sh starts the real
// engine (with --lsp-cpp in the server setting) and calls this config with the JAWATA_LIVE_* names of .vscode-test.live.mjs.
// The editor is the cached copy named by path (useInstallation.fromPath), never a download. fromPath wants the VS Code executable
// inside the copy (the file named code), not the folder; JAWATA_CPP_EDITOR overrides the path.
export default defineConfig({
	label: 'cpp',
	files: 'out/test-live/cpp.test.js',
	workspaceFolder: process.env.JAWATA_LIVE_WORKSPACE,
	useInstallation: {
		fromPath: process.env.JAWATA_CPP_EDITOR ?? '/tmp/35a-chat/packages/vscode/.vscode-test/vscode-linux-x64-1.148.0/code',
	},
	launchArgs: process.env.JAWATA_LIVE_USER_DATA
		? ['--user-data-dir', process.env.JAWATA_LIVE_USER_DATA, '--extensions-dir', `${process.env.JAWATA_LIVE_USER_DATA}/extensions`, '--disable-workspace-trust']
		: [],
	mocha: { timeout: 300000 },
});
