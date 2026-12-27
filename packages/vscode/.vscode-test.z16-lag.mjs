import { defineConfig } from '@vscode/test-cli';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// The typing-lag measurement of Sprint 28i Stage 3.7r (figures 1 and 2 with the engine's built-in model on or off), not part of npm test.
// The window is started with a debugging port so the test can read the chat's page, and with a fresh user-data folder, emptied at each
// load, so no earlier window's state leaks into the measurement. The chat extension must load, so extensions are not disabled.
// The test sends its keys through the debugging port, not through the window, so no xvfb keystrokes reach the person's screen; run it
// under `xvfb-run -a -s "-screen 0 1600x1000x24"` all the same, as the z16 measurement does.
const userData = path.join(os.tmpdir(), 'jawata-z16-lag-user');
fs.rmSync(userData, { recursive: true, force: true });
fs.mkdirSync(userData, { recursive: true });

export default defineConfig({
	label: 'z16-lag',
	files: 'out/test-visual/s27-z16-lag.test.js',
	launchArgs: ['--remote-debugging-port=9333', '--user-data-dir', userData],
	mocha: { timeout: 300000 },
});
