/** The installation wizard's answers and the pure decisions made from them: no port, no DOM, so the tests run them on plain values. */

/** The answer of javaStatus: the Java found on this machine (null when none) and the minimum version the engine names. */
export interface JavaStatus {
  readonly found: string | null;
  readonly minimum: string;
}

/** The answer of licenseStatus: what the licence covers, as one sentence. */
export interface LicenseStatus {
  readonly summary: string;
}

/** A prerequisite a language vertical needs: met or not, and whether the wizard can install it. */
export interface Prerequisite {
  readonly id: string;
  readonly label: string;
  readonly met: boolean;
  readonly installable: boolean;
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
  if (java.found === null) {
    return { ok: false, text: `Java is missing; the minimum is ${java.minimum}.` };
  }
  if (meetsMinimum(java.found, java.minimum)) {
    return { ok: true, text: `Java ${java.found} found; the minimum is ${java.minimum}.` };
  }
  return { ok: false, text: `Java ${java.found} is below the minimum ${java.minimum}.` };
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
