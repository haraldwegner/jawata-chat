// The stand-in studio the screens row starts as the jawataChat.studio command. It starts a stand-in door and a stand-in engine (standIns.mjs),
// writes the door's address and key to studio-door.json, and writes the window's answer file with the engine's address and key, the
// way the real studio does. Never shipped; a proof stand-in only.
// Usage: node standInStudio.mjs <handoffDir> <break> --editor-folder <folder> [--editor-folder <folder> ...]
// Breaks: none (both stand-ins run), door-refuses (the door refuses every key), engine-off (the answer file names a closed port and
// no engine runs). Keys are random per start and are never printed or logged.
import { createHash, randomBytes } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { join } from 'node:path';
import { startDoor, startEngine } from './standIns.mjs';

const [handoffDir, breakName, ...rest] = process.argv.slice(2);
const folders = [];
for (let i = 0; i < rest.length; i += 1) {
  if (rest[i] === '--editor-folder' && rest[i + 1] !== undefined) folders.push(rest[i + 1]);
}

if (!handoffDir || !['none', 'door-refuses', 'engine-off'].includes(breakName)) {
  console.error('usage: standInStudio.mjs <handoffDir> <none|door-refuses|engine-off> --editor-folder <folder> ...');
  process.exit(2);
}

/**
 * The name of the answer file for a set of folders: the same rule as handoffId in packages/studio-start/src/studio.ts (the lowercase
 * hex SHA-256 of the folder strings sorted by their UTF-8 bytes and joined with one newline). Copied here so the stand-in needs no
 * build of that package.
 */
function handoffId(list) {
  const sorted = list.map((f) => Buffer.from(f, 'utf8')).sort(Buffer.compare);
  const joined = Buffer.concat(sorted.flatMap((b, i) => (i === 0 ? [b] : [Buffer.from('\n'), b])));
  return createHash('sha256').update(joined).digest('hex');
}

/** The dashboard the stand-in door answers for getDashboard: one project whose name is the marker the row reads. */
const dashboard = {
  projects: [
    { id: 'standin-project', name: 'standin-door-marker', projectPath: join(handoffDir, 'standin-project'), workspaceName: 'standin-workspace' },
  ],
  runtimeStatuses: {},
  workspaceRuntimeSettings: [],
  eclipseWorkspaces: [],
};

/** The seats view the stand-in engine answers for seatsView: the configuration line the row reads on the Seats tab. */
const seatsView = {
  seats: [],
  errors: [],
  acpBrains: [],
  missingAdapters: [],
  configurations: ['standin-engine-marker'],
  current: 'standin-engine-marker',
  changed: false,
  ownTexts: [],
  nothingDeployed: false,
};

mkdirSync(handoffDir, { recursive: true });
const doorKey = randomBytes(24).toString('hex');
const engineKey = randomBytes(24).toString('hex');

const door = await startDoor({
  key: doorKey,
  answers: { getDashboard: dashboard },
  refuse: breakName === 'door-refuses',
});
writeFileSync(join(handoffDir, 'studio-door.json'), JSON.stringify({ url: door.url, key: doorKey }));

let engineUrl;
let engine;
if (breakName === 'engine-off') {
  // A port that nothing listens on: the answer file names it, and no engine is started.
  const probe = createServer();
  await new Promise((resolve) => probe.listen(0, '127.0.0.1', resolve));
  engineUrl = `http://127.0.0.1:${probe.address().port}`;
  await new Promise((resolve) => probe.close(resolve));
} else {
  engine = await startEngine({ key: engineKey, answers: { seatsView } });
  engineUrl = engine.url;
}

const id = handoffId(folders);
writeFileSync(join(handoffDir, `${id}.json`), JSON.stringify({
  folders,
  workspace: 'standin-workspace',
  url: engineUrl,
  key: engineKey,
  state: 'ready',
  message: '',
}));
writeFileSync(join(handoffDir, 'stand-in.pid'), String(process.pid));

// The stand-in ends by itself after 600 seconds.
setTimeout(async () => {
  await door.close();
  if (engine) await engine.close();
  process.exit(0);
}, 600000);
