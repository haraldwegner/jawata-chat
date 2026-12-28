// The startup choice of the screens page: the wizard alone when asked, else the startup problem text when the studio failed, else the App.
// No `vscode`, `svelte` or `@jawata/*` import, so the plain test compiles it alone.

export interface StartScreensOptions {
  /** True when the page is asked for the wizard screen alone. */
  wizard: boolean;
  /** Asks the host for the startup problem text: a non-empty string when the studio failed, otherwise null or an empty answer. */
  askProblem: () => Promise<unknown>;
  mountProblem: (problem: string) => void;
  mountWizard: () => void;
  mountApp: () => void;
}

/**
 * Mounts exactly one of the three screens. The wizard is mounted without asking the problem. Otherwise the problem is asked first:
 * a non-empty text mounts the problem; null, an empty answer or a rejected question mounts the App.
 * @param options the mount functions and the question
 */
export async function startScreens(options: StartScreensOptions): Promise<void> {
  if (options.wizard) {
    options.mountWizard();
    return;
  }
  let problem: unknown = null;
  try {
    problem = await options.askProblem();
  } catch {
    problem = null;
  }
  if (typeof problem === 'string' && problem !== '') {
    options.mountProblem(problem);
    return;
  }
  options.mountApp();
}
