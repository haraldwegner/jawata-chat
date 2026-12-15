import { defineConfig } from '@vscode/test-cli';

// The look at the cross on a waiting prompt (28i R1.1 D25), not part of npm test: the window is started with a debugging port so the test can
// read the chat's waiting lines and find the cross a real mouse (xdotool) then clicks. JAWATA_QUEUE_OUT is the folder the pictures and the
// result are written to. Run it under `xvfb-run -a -s "-screen 0 1600x1000x24"` so the mouse goes to a virtual display and never to the
// person's own screen.
export default defineConfig({
	label: 'queue-cross',
	files: 'out/test-visual/queue-cross.test.js',
	launchArgs: ['--remote-debugging-port=9334'],
	mocha: { timeout: 240000 },
});
