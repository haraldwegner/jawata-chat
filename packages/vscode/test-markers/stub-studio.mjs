// The stub studio of the marker tests (C1 of R1.1 stage 6): it records its argv in one line of a log, and writes the answer file for the
// window's folders the way the studio does (`<handoffDir>/<sha256 of the sorted folders>.json`), state `ready` with the twelve project-marker
// globs. Its own arguments are `<log file> <handoff folder>`; then `--editor-folder <folder>` for each folder, and the rest the chat adds.
import * as fs from 'node:fs';
import * as path from 'node:path';
import { createHash } from 'node:crypto';

const [logFile, handoffDir] = process.argv.slice(2, 4);
const url = process.argv[4] ?? 'http://127.0.0.1:9';
const rest = process.argv.slice(5);
const folders = [];
for (let i = 0; i < rest.length; i++) {
  if (rest[i] === '--editor-folder' && i + 1 < rest.length) { folders.push(rest[i + 1]); }
}
// A test may make this stub answer late: a file `studio-delay-ms` next to the log holds the milliseconds to wait before the first append.
const delayFile = path.join(path.dirname(logFile), 'studio-delay-ms');
if (fs.existsSync(delayFile)) {
  const delayMs = Number(fs.readFileSync(delayFile, 'utf8').trim());
  if (Number.isFinite(delayMs) && delayMs > 0) { await new Promise(resolve => setTimeout(resolve, delayMs)); }
}
fs.appendFileSync(logFile, JSON.stringify({ folders, argv: rest }) + '\n');

const sorted = folders.map(f => Buffer.from(f, 'utf8')).sort(Buffer.compare);
const joined = Buffer.concat(sorted.flatMap((b, i) => (i === 0 ? [b] : [Buffer.from('\n'), b])));
const id = createHash('sha256').update(joined).digest('hex');

const globs = [
  '**/pom.xml', '**/build.gradle', '**/build.gradle.kts', '**/settings.gradle', '**/settings.gradle.kts', '**/src/main/java',
  '**/src/test/java', '**/.project', '**/.classpath', '**/META-INF/MANIFEST.MF', '**/plugin.xml', '**/feature.xml',
];
fs.mkdirSync(handoffDir, { recursive: true });
const answer = {
  state: 'ready', workspace: 'markers-stub', url, key: 'stub-key', message: '', projectMarkers: globs,
  answered: fs.readFileSync(logFile, 'utf8').split('\n').filter(l => l.trim() !== '').length,
};
const target = path.join(handoffDir, `${id}.json`);
fs.writeFileSync(`${target}.tmp`, JSON.stringify(answer));
fs.renameSync(`${target}.tmp`, target);
