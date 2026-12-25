import { defineConfig } from '@vscode/test-cli';

// The look at the layout of the Jawata Project Manager's rows and row menu (28i R1.2-3 round 2, T1), not part of npm test: the
// window is started with a debugging port so the test can read the rows' geometry off the page. JAWATA_ROWS_OUT is the folder
// the picture and the numbers are written to. Run it under `xvfb-run -a -s "-screen 0 1600x1000x24"`.
export default defineConfig({
	label: 'project-rows-layout',
	files: 'out/test-visual/project-rows-layout.test.js',
	launchArgs: ['--remote-debugging-port=9336'],
	mocha: { timeout: 240000 },
});
