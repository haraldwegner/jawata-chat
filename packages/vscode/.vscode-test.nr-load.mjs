import { defineConfig } from '@vscode/test-cli';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// The chat page under load (Sprint 28i Stage R1.2, the NR harness): one isolated window with a stand-in agent only, a busy-loop load
// on the cpus the window may use, and a CPU profile of the chat page and of the workbench page, to see whether the chat's work blocks
// the window. Not part of npm test; run by the test staff with the window's own display.
// The window is started with a debugging port (JAWATA_NR_PORT, default 9334) and with a fresh user-data folder, emptied at each load,
// so no earlier window's state leaks into the measurement. The chat extension must load, so extensions are not disabled.
const port = process.env.JAWATA_NR_PORT ?? '9334';
const userData = path.join(os.tmpdir(), 'jawata-nr-load-user');
fs.rmSync(userData, { recursive: true, force: true });
fs.mkdirSync(userData, { recursive: true });

export default defineConfig({
	label: 'nr-load',
	files: 'out/test-visual/s28-nr-load.test.js',
	launchArgs: [`--remote-debugging-port=${port}`, '--user-data-dir', userData],
	// 15 minutes: the longest scenario, with its waits, must fit in one test.
	mocha: { timeout: 900000 },
});
