import { defineConfig } from '@vscode/test-cli';

// The look at whether the screens view reads one answer from the page against the stand-ins (28l S7 e3), not part of npm test: the
// window is started with a debugging port so the test can read the page. JAWATA_SCREENS_OUT is the folder screens-reach.json is written
// to; screens-proof.sh starts this window and its stand-ins. Run it under `xvfb-run -a -s "-screen 0 1600x1000x24"`.
export default defineConfig({
	label: 'screens-reach',
	files: 'out/test-visual/screens-reach.test.js',
	launchArgs: [
		'--remote-debugging-port=9336',
		`--user-data-dir=${process.env.SCREENS_USER_DATA ?? ''}`,
		`--extensions-dir=${process.env.SCREENS_EXTENSIONS ?? ''}`,
		process.env.SCREENS_FOLDER ?? '',
	],
	mocha: { timeout: 120000 },
});
