// Checks the built Screens page and the packed Screens bundle before a package is made.
//   node scripts/check-screens-fresh.mjs built   -> lists the built copies older than their source (packages/studio-screens)
//   node scripts/check-screens-fresh.mjs bundle  -> lists the stale words the packed bundle still draws (packages/vscode/dist)
// The repository root is JAWATA_CHAT_ROOT when set (as scripts/package-vsix.sh sets it), otherwise the folder above this script.
// Imports only node built-ins.
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { basename, dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const DEFAULT_ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const STALE_WORDS = ['JAWATA runtime not downloaded'];

// Every file under a folder, as full paths, in any order.
function walk(folder) {
  const files = [];
  for (const entry of readdirSync(folder, { withFileTypes: true })) {
    const full = join(folder, entry.name);
    if (entry.isDirectory()) files.push(...walk(full));
    else files.push(full);
  }
  return files;
}

/**
 * The sorted paths, relative to srcDir with `/` separators, of the source files whose built copy under builtDir is missing or older than
 * the source. A file whose name holds `.test.` is ignored (the build deletes the test files), and so is a `.d.ts` file (types are built
 * elsewhere). A `.ts` source is compared with its `.js` copy; every other file with the same relative path. Throws naming srcDir when it
 * does not exist; a builtDir that does not exist makes every source file stale.
 */
export function staleBuiltFiles(srcDir, builtDir) {
  if (!existsSync(srcDir)) throw new Error(`no source folder ${srcDir}`);
  const stale = [];
  for (const file of walk(srcDir)) {
    if (basename(file).includes('.test.') || file.endsWith('.d.ts')) continue;
    const rel = relative(srcDir, file).split(sep).join('/');
    const counterpart = rel.endsWith('.ts') ? `${rel.slice(0, -3)}.js` : rel;
    const built = join(builtDir, counterpart);
    if (!existsSync(built) || statSync(built).mtimeMs < statSync(file).mtimeMs) stale.push(rel);
  }
  return stale.sort();
}

/**
 * The words of the list that occur in the bundle file's text, in the order of the list (String.prototype.indexOf). Throws naming the
 * file when it does not exist.
 */
export function drawnWordsIn(bundleFile, words) {
  if (!existsSync(bundleFile)) throw new Error(`no bundle file ${bundleFile}`);
  const text = readFileSync(bundleFile, 'utf8');
  return words.filter((word) => text.indexOf(word) !== -1);
}

// The command line: prints one line per finding on stderr and exits 1, or one ok line and exits 0; 2 for an unknown argument.
function main(argv) {
  const root = process.env.JAWATA_CHAT_ROOT || DEFAULT_ROOT;
  const mode = argv[2];
  if (mode === 'built') {
    const stale = staleBuiltFiles(join(root, 'packages', 'studio-screens', 'src'), join(root, 'packages', 'studio-screens', 'dist', 'src'));
    if (stale.length) {
      for (const file of stale) console.error(`stale built copy of the Screens page: ${file}`);
      return 1;
    }
    console.log('ok: the built Screens page is not older than its source');
    return 0;
  }
  if (mode === 'bundle') {
    const drawn = drawnWordsIn(join(root, 'packages', 'vscode', 'dist', 'screens-webview.js'), STALE_WORDS);
    if (drawn.length) {
      for (const word of drawn) console.error(`the packed Screens bundle still draws: ${word}`);
      return 1;
    }
    console.log('ok: the packed Screens bundle draws no stale line');
    return 0;
  }
  console.error('usage: node scripts/check-screens-fresh.mjs built|bundle');
  return 2;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = main(process.argv);
}
