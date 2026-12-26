/** The installation wizard's answers and the pure decisions made from them: no port, no DOM, so the tests run them on plain values. */

/** The mouseover of the Install or update jawata button: what it does, in one sentence. */
export const INSTALL_JAWATA_TITLE = 'Downloads the jawata engine, or updates it when it is already installed.';

/** The mouseover of the Install or update the studio button: what it does, in one sentence. */
export const INSTALL_STUDIO_TITLE = 'Downloads the jawata studio for this computer, or updates it when it is already installed, and sets jawataChat.studio.';

/** The mouseover of the Update the IDE button: what it does, in one sentence. */
export const UPDATE_IDE_TITLE = 'Opens the jawata-ide download page in your web browser.';

/** The answer of javaStatus: whether Java is found, its version and folder (null when none), the minimum the engine names, and whether it is met. */
export interface JavaStatus {
  readonly found: boolean;
  readonly version: string | null;
  readonly folder: string | null;
  readonly minimum: number | null;
  readonly met: boolean;
}

/** The answer of licenseStatus: what the licence covers, as one sentence. */
export interface LicenseStatus {
  readonly summary: string;
}

/** A prerequisite a language vertical needs: met or not, the version and folder found (null when none), and what is missing (null when nothing). */
export interface Prerequisite {
  readonly id: string;
  readonly label: string;
  readonly met: boolean;
  readonly version: string | null;
  readonly folder: string | null;
  readonly missing: string | null;
}

/** A language vertical, with the prerequisite it needs (null when it needs none). */
export interface Vertical {
  readonly id: string;
  readonly label: string;
  readonly prerequisite: Prerequisite | null;
}

/** The answer of languageVerticals: the verticals, and the other languages that have only the horizontal part. */
export interface LanguageVerticals {
  readonly verticals: readonly Vertical[];
  readonly others: readonly { readonly id: string; readonly label: string }[];
}

/** One row of the Agent programs part: the label, whether its adapter is found, the adapter button, and its login command if known. */
export interface AgentRow {
  readonly id: string;
  readonly label: string;
  readonly found: 'found' | 'missing';
  readonly adapterButton: 'Install adapter' | 'Update adapter';
  readonly loginCommand: string | null;
}

/**
 * Whether a found version meets the minimum, comparing dotted numbers part by part (so 10 is above 9, and 21.1 is above 21.0.5). A missing
 * version meets nothing.
 * @param found the version found, or null
 * @param minimum the minimum version
 * @returns true when found is at least the minimum
 */
export function meetsMinimum(found: string | null, minimum: string): boolean {
  if (found === null) { return false; }
  const have = found.split('.').map(Number);
  const need = minimum.split('.').map(Number);
  for (let i = 0; i < Math.max(have.length, need.length); i++) {
    const a = have[i] ?? 0;
    const b = need[i] ?? 0;
    if (a !== b) { return a > b; }
  }
  return true;
}

/**
 * The sentence of the Java part: found and meeting the minimum, found below it, or none found. `ok` is false for the last two, which the
 * screen marks as needing attention.
 * @param java the answer of javaStatus
 * @returns the sentence and whether Java is fine
 */
export function javaSentence(java: JavaStatus): { ok: boolean; text: string } {
  if (!java.found) {
    return { ok: false, text: java.minimum === null ? 'Java is missing.' : `Java is missing; the minimum is ${java.minimum}.` };
  }
  const at = java.folder === null ? '' : ` at ${java.folder}`;
  if (java.minimum === null) {
    return { ok: true, text: `Java ${java.version} found${at}.` };
  }
  if (java.met) {
    return { ok: true, text: `Java ${java.version} found${at}; the minimum is ${java.minimum}.` };
  }
  return { ok: false, text: `Java ${java.version} found${at} is below the minimum ${java.minimum}.` };
}

/**
 * The rows of the Agent programs part: one per conversation brain, with its label, whether it is found (ready), the adapter button the
 * wizard shows for it, and the login command from the brain status of the same id (null when there is no such status).
 * @param brains the conversation brains
 * @param statuses the brain statuses
 * @returns one row per brain, in the order of the brains
 */
export function agentRows(
  brains: readonly { readonly id: string; readonly label: string; readonly ready: boolean }[],
  statuses: readonly { readonly id: string; readonly loginCommand?: string | null }[],
): AgentRow[] {
  return brains.map(brain => {
    const status = statuses.find(s => s.id === brain.id);
    return {
      id: brain.id,
      label: brain.label,
      found: brain.ready ? 'found' : 'missing',
      adapterButton: brain.ready ? 'Update adapter' : 'Install adapter',
      loginCommand: status?.loginCommand ?? null,
    };
  });
}

/**
 * The name of the editor's theme for the Defaults part: the string as it is, the name of an object, or the host's own text for null.
 * @param theme the answer of editorTheme
 * @returns the name to show
 */
export function themeName(theme: string | { readonly name: string } | null): string {
  if (theme === null) { return "the host's own"; }
  return typeof theme === 'string' ? theme : theme.name;
}

/**
 * The sentence of one prerequisite of a language vertical: met with its version and folder, or not met with what is missing and the version found.
 * @param prerequisite the prerequisite as languageVerticals answers it
 * @returns the sentence and whether the prerequisite is met
 */
export function prerequisiteSentence(prerequisite: Prerequisite): { ok: boolean; text: string } {
  const at = prerequisite.folder === null ? '' : ` at ${prerequisite.folder}`;
  if (prerequisite.met) {
    const version = prerequisite.version === null ? '' : `, version ${prerequisite.version}`;
    return { ok: true, text: `${prerequisite.label}: met${version}${at}.` };
  }
  const missing = prerequisite.missing === null ? '' : ` ${prerequisite.missing}`;
  const found = prerequisite.version === null ? '' : ` Found version ${prerequisite.version}${at}.`;
  return { ok: false, text: `needs ${prerequisite.label}: not met.${missing}${found}` };
}

/**
 * The no-engine line: when javaStatus failed (its message is not empty), the line jawata is not installed or not running, and as its
 * mouseover the raw message of javaStatus and of the other failed parts, one to a line. Null when javaStatus did not fail.
 * @param javaMessage the failure message of javaStatus, or the empty string
 * @param otherMessages the failure messages of the other parts
 * @returns the line and its mouseover text, or null
 */
export function noEngineLine(javaMessage: string, otherMessages: readonly string[]): { readonly line: string; readonly title: string } | null {
  if (javaMessage === '') { return null; }
  return { line: 'jawata is not installed or not running', title: [javaMessage, ...otherMessages].join('\n') };
}
