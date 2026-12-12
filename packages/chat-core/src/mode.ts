import type { ViewSession } from './view.js';

/**
 * The id of the session's Team/Single option: the engine's `mode` (the value of acp-contract's MODE_OPTION_ID). Claude's permission
 * mode is also called `mode`, so an option is taken for the engine's only when its values are team and single (see modeOf).
 */
export const MODE_OPTION = 'mode';

/**
 * The engine's Team/Single option, recognised locally so this package keeps no dependency on acp-contract (the sources import only the
 * SDK and their own files). This rule is pinned to acp-contract's isEngineModeOption by the agreement test in test/mode.test.mjs: the
 * two must answer the same for every option shape there.
 */
function isEngineModeOption(option: unknown): boolean {
  const o = option as { id?: unknown; type?: unknown; options?: { value?: unknown }[] };
  return o.id === MODE_OPTION && o.type === 'select' && Array.isArray(o.options) && o.options.length === 2 &&
    o.options[0]?.value === 'team' && o.options[1]?.value === 'single';
}

/** Whether the session's team mode is on, as the agent last reported it; null when the session carries no engine mode option. */
export function modeOf(session: Pick<ViewSession, 'configOptions'> | null | undefined): { team: boolean } | null {
  for (const option of session?.configOptions ?? []) {
    if (isEngineModeOption(option)) { return { team: (option as { currentValue?: unknown }).currentValue === 'team' }; }
  }
  return null;
}
