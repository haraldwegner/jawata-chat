import { defineConfig } from '@vscode/test-cli';

// The record of the screens view against the real engine and the real studio door (F1, 28l S7): not part of npm test. The window is
// started by screens-record.sh, which writes the studio's settings; this config only names the test file and the window's launch
// arguments, the same as the reach config. JAWATA_SCREENS_OUT is the folder screens-record.json is written to; JAWATA_SCREENS_RECORD
// is the answers file the recorder writes. Run it under `xvfb-run -a -s "-screen 0 1600x1000x24"`.
export default defineConfig({
	label: 'screens-record',
	files: 'out/test-visual/screens-record.test.js',
	launchArgs: [
		'--remote-debugging-port=9336',
		`--user-data-dir=${process.env.SCREENS_USER_DATA ?? ''}`,
		`--extensions-dir=${process.env.SCREENS_EXTENSIONS ?? ''}`,
		process.env.SCREENS_FOLDER ?? '',
	],
	mocha: { timeout: 240000 },
});
