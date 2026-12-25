// Stand-in studio for the screens window row: it writes the handoff files from /tmp/c4-live/serve.json and stays alive.
// It starts no engine and no door; those belong to the studio's own live-serve row. No key is printed or logged.
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';

const REQUIRED = ['engineUrl', 'engineToken', 'doorUrl', 'doorKey', 'workspace'];

// The same rule as handoffId in standInStudio.mjs: lowercase hex SHA-256 of the folders sorted by UTF-8 bytes, joined by one newline.
function handoffId(list) {
  const sorted = list.map((f) => Buffer.from(f, 'utf8')).sort(Buffer.compare);
  const joined = Buffer.concat(sorted.flatMap((b, i) => (i === 0 ? [b] : [Buffer.from('\n'), b])));
  return createHash('sha256').update(joined).digest('hex');
}

/** Writes studio-door.json and <id>.json into handoffDir; returns the id. Throws before writing when a field is missing. */
export function writeHandoff(serveJsonText, handoffDir, folders) {
  const serve = JSON.parse(serveJsonText);
  for (const field of REQUIRED) {
    if (serve[field] === undefined || serve[field] === null || serve[field] === '') {
      throw new Error(`serve.json lacks ${field}`);
    }
  }
  const id = handoffId(folders);
  writeFileSync(join(handoffDir, 'studio-door.json'), JSON.stringify({ url: serve.doorUrl, key: serve.doorKey }));
  writeFileSync(
    join(handoffDir, `${id}.json`),
    JSON.stringify({
      folders,
      workspace: serve.workspace,
      url: serve.engineUrl.replace(/\/screens$/, ''),
      key: serve.engineToken,
      state: 'ready',
      message: '',
    }),
  );
  return id;
}

function main(argv) {
  const handoffDir = argv[2];
  const servePath = argv[3];
  const folders = [];
  for (let i = 4; i < argv.length; i += 1) {
    if (argv[i] === '--editor-folder' && argv[i + 1]) {
      folders.push(resolve(argv[i + 1]));
      i += 1;
    } else if (['--editor-window', '--editor-pid', '--editor-seq', '--plans-folder'].includes(argv[i]) && argv[i + 1] !== undefined) {
      i += 1;
    } else {
      process.stderr.write('usage: serveStudio.mjs <handoffDir> <serve.json> --editor-folder <folder> [...]\n');
      process.exit(2);
    }
  }
  if (!handoffDir || !servePath || folders.length === 0) {
    process.stderr.write('usage: serveStudio.mjs <handoffDir> <serve.json> --editor-folder <folder> [...]\n');
    process.exit(2);
  }
  let text;
  try {
    text = readFileSync(servePath, 'utf8');
  } catch {
    process.stderr.write(`serve.json not readable: ${servePath}\n`);
    process.exit(2);
  }
  writeHandoff(text, handoffDir, folders);
  writeFileSync(join(handoffDir, 'stand-in.pid'), String(process.pid));
  setTimeout(() => {}, 600_000);
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main(process.argv);
}
