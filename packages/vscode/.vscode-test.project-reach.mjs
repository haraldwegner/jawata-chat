import { defineConfig } from '@vscode/test-cli';

// The look at whether everything the Jawata Project Manager draws can be reached (28i R1.1 page repair cut 1), not part of npm test: the
// window is started with a debugging port so the test can scroll the page to its end and read where its last element then is.
// JAWATA_REACH_OUT is the folder the pictures and the numbers are written to. Run it under `xvfb-run -a -s "-screen 0 1600x1000x24"`.
export default defineConfig({
	label: 'project-reach',
	files: 'out/test-visual/project-reach.test.js',
	launchArgs: ['--remote-debugging-port=9335'],
	mocha: { timeout: 240000 },
});
