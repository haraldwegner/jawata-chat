import { existsSync } from 'node:fs';
import { join } from 'node:path';

/**
 * Says which file of the studio's page this build lacks, or null when it has the script and the style sheet. The page is put into
 * dist/studio-page by scripts/build-studio-page.sh from the jawata-studio commit studio.ref names. Imports no vscode module, so a
 * plain test runs it.
 * @param dist the extension's dist folder
 * @returns the sentence the view shows instead of the screens, or null
 */
export function missingStudioPage(dist: string): string | null {
  for (const file of ['screens-page.js', 'screens-page.css']) {
    if (!existsSync(join(dist, 'studio-page', file))) {
      return `The screens page is missing from this build: dist/studio-page/${file}. It is built by scripts/build-studio-page.sh from the jawata-studio commit that studio.ref names.`;
    }
  }
  return null;
}
