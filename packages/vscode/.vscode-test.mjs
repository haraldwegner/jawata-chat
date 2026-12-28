import { defineConfig } from '@vscode/test-cli';
import { createRequire } from 'node:module';
import * as fs from 'node:fs';
import * as http from 'node:http';
import * as net from 'node:net';
import * as os from 'node:os';
import * as path from 'node:path';
import { engineJarReading } from './.vscode-test-engine.mjs';

const require = createRequire(import.meta.url);
const here = path.dirname(new URL(import.meta.url).pathname);

/**
 * A workspace folder for a window started to test the chat's start (28h D57 (e)): its settings name the agent, so the chat connects as the
 * window starts, before a test can set anything. Kept under .vscode-test, which holds what the tests write; written anew on every run.
 */
function startWorkspace(name, agent) {
	const folder = path.join(here, '.vscode-test', `start-${name}`);
	fs.mkdirSync(path.join(folder, '.vscode'), { recursive: true });
	fs.writeFileSync(path.join(folder, '.vscode', 'settings.json'), JSON.stringify({ 'jawataChat.agent': agent }, null, 1));
	return folder;
}

/** A port nothing listens at: taken and given back at once. */
const closedPort = await new Promise(resolve => {
	const server = net.createServer().listen(0, '127.0.0.1', () => { const { port } = server.address(); server.close(() => resolve(port)); });
});
const node = process.env.npm_node_execpath || process.execPath;
// the engine's jar: its path and version are printed before the editor starts, and a missing jar is said as `not run: engine jar missing at <path>`
const engineReading = engineJarReading({
	env: process.env,
	defaultPath: path.resolve(here, '../../../jawata-mcp/build/dist/target/dist/jawata.jar'),
	exists: fs.existsSync,
	listFolder: folder => fs.readdirSync(folder),
});
console.log(engineReading.line);
const engineJar = engineReading.path;
// each start window has a user folder of its own, so no setting another test left there (a studio, an agent) reaches it
// It is emptied first: a window remembers its last conversation, and these start with none.
const ownUser = name => {
	const folder = path.join(here, '.vscode-test', `user-data-start-${name}`);
	fs.rmSync(folder, { recursive: true, force: true });
	return ['--user-data-dir', folder];
};

// The editor tests of npm test, each set in a VS Code of its own: the compiled tests under out/test, and
// the one that looks at the real page, which needs a window no other test has touched; and the chat's start
// (28h D57 (e)), each in a window whose workspace names the agent before the extension starts.
/**
 * The window of the marker tests (C1 of R1.1 stage 6): a folder under the system's temporary folder, made anew on every run, whose settings
 * hand the studio over to the stub of test-markers/stub-studio.mjs. The tests read the folder from JAWATA_MARKERS_DIR.
 */
function markersWorkspace() {
	const folder = path.join(os.tmpdir(), 'jawata-markers-window');
	fs.rmSync(folder, { recursive: true, force: true });
	fs.mkdirSync(folder, { recursive: true });
	return folder;
}
const markersFolder = markersWorkspace();

// the address the studio's answer names: the chat probes it before it uses an answer, so a live server answers for the whole run
const markersServer = http.createServer((req, res) => res.end('ok'));
await new Promise(resolve => markersServer.listen(0, '127.0.0.1', resolve));
markersServer.unref();
const markersUrl = `http://127.0.0.1:${markersServer.address().port}`;

/**
 * The launch of the marker window: its user folder (emptied by ownUser) holds the studio setting at user level, because the editor takes
 * `jawataChat.studio` only from the user's settings (it is a machine setting; a workspace cannot set it).
 */
function markersLaunch() {
	const args = ownUser('markers');
	const user = args[1];
	const handoff = path.join(markersFolder, 'handoff');
	const stub = path.join(here, 'test-markers', 'stub-studio.mjs');
	fs.mkdirSync(path.join(user, 'User'), { recursive: true });
	fs.writeFileSync(path.join(user, 'User', 'settings.json'), JSON.stringify({
		'jawataChat.studio': { command: process.env.npm_node_execpath || process.execPath, args: [stub, path.join(markersFolder, 'studio-calls.jsonl'), handoff, markersUrl], handoffDir: handoff },
	}, null, 1));
	return args;
}

export default defineConfig([
	{ label: 'editor', files: 'out/test/**/*.test.js', mocha: { timeout: 60000 } },
	{ label: 'webview', files: 'out/test-webview/**/*.test.js', mocha: { timeout: 60000 } },
	{
		label: 'start', files: 'out/test-start/**/*.test.js', mocha: { timeout: 120000 }, env: { JAWATA_CHAT_CONNECT_AT_START: '1' },
		workspaceFolder: startWorkspace('connected', { command: node, args: [require.resolve('@jawata/acp-contract/replay'), require.resolve('@jawata/acp-contract/sessions/R1-jawata.jsonl')] }),
		launchArgs: ownUser('connected'),
	},
	{
		label: 'start-unreachable', files: 'out/test-start-unreachable/**/*.test.js', mocha: { timeout: 120000 }, env: { JAWATA_CHAT_CONNECT_AT_START: '1' },
		workspaceFolder: startWorkspace('unreachable', { command: 'java', args: ['-jar', engineJar, '--acp'], env: { JAWATA_URL: `http://127.0.0.1:${closedPort}`, JAWATA_KEY: 'none' } }),
		launchArgs: ownUser('unreachable'),
	},
	{
		label: 'markers', files: 'out/test-markers/**/*.test.js', mocha: { timeout: 120000 }, env: { JAWATA_MARKERS_DIR: markersFolder },
		workspaceFolder: markersFolder, launchArgs: markersLaunch(),
	},
]);
