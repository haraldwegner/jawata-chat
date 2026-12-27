import { defineConfig } from '@vscode/test-cli';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// The window test of the grey words with the built-in model on (Sprint 28i Stage 3.7r), not part of npm test.
// The window is started with a debugging port so the test can read the chat's page, and with a fresh user-data folder, emptied at each
// load, so no earlier window's state leaks into the run. The chat extension must load, so extensions are not disabled.
// The test sends its keys through the debugging port, not through the window; run it under `xvfb-run -a -s "-screen 0 1600x1000x24"`.
const userData = path.join(os.tmpdir(), 'jawata-words-window-user');
fs.rmSync(userData, { recursive: true, force: true });
fs.mkdirSync(userData, { recursive: true });

export default defineConfig({
	label: 'words-window',
	files: 'out/test-visual/s28i-words-window.test.js',
	launchArgs: ['--remote-debugging-port=9334', '--user-data-dir', userData],
	mocha: { timeout: 900000 },
});
