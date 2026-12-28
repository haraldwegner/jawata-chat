// Sprint 28l S7r step 7: the jawata-studio commit this repository builds against (studio.ref), read from a studio checkout.
// The Svelte screens live only in jawata-studio; a test here that compares against them reads them at that commit with
// `git show`, so the checkout's own branch and its uncommitted changes do not matter, only that it holds the commit.
// The checkout is JAWATA_STUDIO, or the folder jawata-studio beside this repository.
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/**
 * The studio checkout and the commit studio.ref names, checked: the checkout exists, is jawata-studio, and holds the commit.
 * @param env the environment to read JAWATA_STUDIO from
 * @param root the repository root that holds studio.ref
 * @returns `{ dir, ref }`
 * @throws Error with the sentence that says what is missing and how to give it
 */
export function studioCheckout(env = process.env, root = repoRoot) {
  const refFile = path.join(root, 'studio.ref');
  if (!existsSync(refFile)) throw new Error('studio.ref is missing: it names the jawata-studio commit the Screens view ships');
  const ref = readFileSync(refFile, 'utf8').trim();
  const dir = path.resolve(env.JAWATA_STUDIO ?? path.join(root, '..', 'jawata-studio'));
  if (!existsSync(dir)) throw new Error(`no jawata-studio checkout at ${dir} (set JAWATA_STUDIO to a checkout that holds ${ref})`);
  if (!existsSync(path.join(dir, 'scripts', 'build-webview-page.sh'))) throw new Error(`${dir} is not a jawata-studio checkout with scripts/build-webview-page.sh`);
  try {
    execFileSync('git', ['-C', dir, 'cat-file', '-e', `${ref}^{commit}`], { stdio: 'ignore' });
  } catch {
    throw new Error(`${dir} does not hold the commit ${ref} that studio.ref names; fetch it there, or set JAWATA_STUDIO to a checkout that holds it`);
  }
  return { dir, ref };
}

/**
 * One file of the studio at the commit studio.ref names.
 * @param file the path inside the studio repository, for example src/lib/components/SeatsView.svelte
 * @param checkout the result of studioCheckout()
 * @returns the file's text at that commit
 */
export function studioFileAtRef(file, checkout = studioCheckout()) {
  return execFileSync('git', ['-C', checkout.dir, 'show', `${checkout.ref}:${file}`], { encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 });
}
