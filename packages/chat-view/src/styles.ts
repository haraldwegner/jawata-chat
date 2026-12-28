/**
 * The chat's own styles. Every rule is scoped to the element the view is mounted in (`.jc-chat`), so
 * the view can sit in any host's page without touching it. Colours and fonts come from the host's
 * theme inputs, `--jc-host-<name>`, which the host's adapter sets from its own theme (the extension maps
 * them in `packages/vscode/src/ui/theme.ts`); each has a fallback that follows the browser's own colour scheme. A handful
 * of colours are ours, named once below: the accent, the two outcomes and the warning.
 */

/** The tokens every rule below draws on. Nothing else in this file names a colour or a font. */
const TOKENS = `
  --jc-font: var(--jc-host-font, system-ui, sans-serif);
  --jc-size: var(--jc-host-size, 13px);
  --jc-text: var(--jc-host-text, CanvasText);
  --jc-ground: var(--jc-host-ground, Canvas);
  --jc-raised: var(--jc-host-raised, color-mix(in srgb, Canvas 90%, CanvasText));
  --jc-edge: var(--jc-host-edge, color-mix(in srgb, CanvasText 22%, transparent));
  --jc-quiet: color-mix(in srgb, var(--jc-text) 62%, transparent);
  --jc-field: var(--jc-host-field, Canvas);
  --jc-field-text: var(--jc-host-field-text, CanvasText);
  --jc-accent: var(--jc-host-accent, #2f6fdb);
  --jc-on-accent: var(--jc-host-on-accent, #ffffff);
  --jc-ok: var(--jc-host-ok, #2e9d57);
  --jc-bad: var(--jc-host-bad, #d94141);
  --jc-warn: var(--jc-host-warn, #c98a1a);
  --jc-mine: var(--jc-host-mine, color-mix(in srgb, var(--jc-accent) 25%, var(--jc-ground)));
  --jc-mine-text: var(--jc-host-mine-text, var(--jc-text));
  --jc-gap: 8px;
  --jc-pad: 12px;
  --jc-round: 8px;
  /* what lies behind a picture shown full size over the chat (28h D57 (b)) */
  --jc-backdrop: color-mix(in srgb, var(--jc-ground) 85%, transparent);
`;

/** Rules as [selectors, declarations]; the scope is put in front of every selector here, once. */
type Rule = [selectors: string, declarations: string];

/** The class of the element every rule is scoped to: whoever shows a page of ours puts it on that page's root. */
export const STYLE_SCOPE = 'jc-chat';

const SCOPE = `.${STYLE_SCOPE}`;

const scoped = (rules: Rule[]): string => rules
  .map(([selectors, declarations]) => `${selectors.split(',').map(s => `${SCOPE} ${s.trim()}`.trim()).join(',\n')} {${declarations}}`)
  .join('\n');

const hostRule = `${SCOPE} {${TOKENS}
  position: relative; display: flex; flex-direction: column; height: 100vh; overflow: hidden;
  font: var(--jc-size) / 1.45 var(--jc-font); color: var(--jc-text); background: var(--jc-ground);
}
${SCOPE}, ${SCOPE} *, ${SCOPE} *::before, ${SCOPE} *::after { box-sizing: border-box; }`;

const RULES: Rule[] = [
  // the banner: who the chat is connected to
  ['.session-banner', 'display: none; align-items: center; gap: var(--jc-gap); padding: 8px var(--jc-pad); border-bottom: 1px solid var(--jc-edge); background: var(--jc-raised);'],
  ['.session-banner.visible', 'display: flex;'],
  ['.session-banner .dot', 'flex: none; width: 8px; height: 8px; border-radius: 50%; background: var(--jc-ok);'],
  ['.session-banner .info', 'flex: 1; min-width: 0;'],
  ['.session-banner .agent', 'font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;'],
  ['.session-banner .status', 'flex: none; display: flex; align-items: center;'],
  ['.banner-btn', 'flex: none; font: inherit; font-size: 0.9em; padding: 2px 8px; border-radius: 4px; cursor: pointer; color: var(--jc-text); background: transparent; border: 1px solid var(--jc-edge);'],
  ['.banner-btn:hover', 'background: var(--jc-mine);'],

  // the conversation
  ['.messages', 'flex: 1; min-height: 0; overflow-y: auto; overflow-anchor: none; display: flex; flex-direction: column; gap: var(--jc-gap); padding: var(--jc-pad);'],
  // the sentence above the first entry while older turns exist, and the spacers that stand for the entries not drawn (28i round 8, step 8c)
  ['.earlier-turns', 'align-self: center; font-size: 0.9em; opacity: 0.8; padding: 4px 8px;'],
  ['.entry-gap', 'flex: none;'],
  ['.message', 'padding: 8px 12px; border-radius: var(--jc-round); overflow-wrap: anywhere;'],
  ['.message.user', 'align-self: flex-end; max-width: 92%; white-space: pre-wrap; background: var(--jc-mine); color: var(--jc-mine-text);'],
  // a message of his of more than six lines is shown folded: its first six lines under a fade, and a button to open it (Stage 27 (z3))
  ['.user-text', 'line-height: 1.5;'],
  ['.user-text.folded', 'max-height: 9em; overflow: hidden; -webkit-mask-image: linear-gradient(to bottom, currentColor 60%, transparent); mask-image: linear-gradient(to bottom, currentColor 60%, transparent);'],
  ['.user-more', 'display: block; margin: 4px 0 0 auto; font: inherit; font-size: 0.85em; padding: 0 8px; border-radius: 4px; cursor: pointer; color: var(--jc-mine-text); background: transparent; border: 1px solid currentColor;'],
  ['.message.assistant', 'align-self: stretch; padding-inline: 0; white-space: pre-wrap;'],
  ['.message.assistant.md-rendered', 'white-space: normal;'],
  ['.message.error', 'color: var(--jc-bad); border: 1px solid var(--jc-bad); background: color-mix(in srgb, var(--jc-bad) 10%, transparent);'],
  ['.turn', 'display: flex; flex-direction: column; gap: 6px;'],

  // what the assistant wrote, as markdown
  ['.md-rendered > :first-child', 'margin-top: 0;'],
  ['.md-rendered > :last-child', 'margin-bottom: 0;'],
  ['.md-rendered p, .md-rendered ul, .md-rendered ol, .md-rendered pre, .md-rendered blockquote, .md-rendered table', 'margin: 0 0 0.7em;'],
  ['.md-rendered ul, .md-rendered ol', 'padding-left: 1.5em;'],
  ['.md-rendered h1, .md-rendered h2, .md-rendered h3, .md-rendered h4', 'margin: 0.9em 0 0.4em; line-height: 1.25;'],
  ['.md-rendered code', 'font-family: var(--jc-host-mono, ui-monospace, monospace); font-size: 0.92em; padding: 0.1em 0.35em; border-radius: 4px; background: var(--jc-raised);'],
  ['.md-rendered pre', 'overflow-x: auto; padding: 8px 10px; border-radius: 6px; background: var(--jc-raised);'],
  ['.md-rendered pre code', 'padding: 0; background: none;'],
  ['.md-rendered blockquote', 'padding-left: 10px; border-left: 3px solid var(--jc-edge); color: var(--jc-quiet);'],
  ['.md-rendered a', 'color: var(--jc-host-link, var(--jc-accent));'],
  ['.md-rendered table', 'border-collapse: collapse;'],
  ['.md-rendered th, .md-rendered td', 'padding: 3px 8px; border: 1px solid var(--jc-edge);'],

  // thinking, as one line that opens
  ['.thought-block', 'color: var(--jc-quiet);'],
  ['.thought-block summary', 'cursor: pointer; user-select: none; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;'],
  ['.thought-block[open] .thought-gist', 'display: none;'],
  ['.thought-label', 'font-weight: 600;'],
  ['.thought-block .thought-content', 'margin-top: 4px; padding-left: 10px; border-left: 2px solid var(--jc-edge); white-space: pre-wrap;'],

  // tool calls, in Agent Control below the agent that made them: a line that folds
  ['.tool-call-inline', 'font-size: 0.92em;'],
  ['.tool-call-inline summary', 'display: flex; gap: 6px; align-items: baseline; cursor: pointer; list-style: none;'],
  ['.tool-call-inline summary::-webkit-details-marker', 'display: none;'],
  ['.tc-kind', 'flex: none; width: 1.2em; text-align: center; color: var(--jc-quiet);'],
  ['.tc-body', 'margin: 2px 0 6px 1.4em; display: flex; flex-direction: column; gap: 4px;'],
  ['.tc-label', 'font-size: 0.85em; text-transform: uppercase; color: var(--jc-quiet);'],
  ['.tc-body pre', 'margin: 0; padding: 6px 8px; max-height: 240px; overflow: auto; border-radius: 6px; background: var(--jc-raised); font-family: var(--jc-host-mono, ui-monospace, monospace); font-size: 0.92em;'],
  ['.tc-diff-path', 'font-size: 0.9em; color: var(--jc-quiet);'],
  ['.tc-diff .add', 'display: block; color: var(--jc-ok);'],
  ['.tc-diff .del', 'display: block; color: var(--jc-bad);'],
  ['.tc-icon', 'flex: none; width: 1.2em; text-align: center;'],
  ['.tc-icon.completed', 'color: var(--jc-ok);'],
  ['.tc-icon.failed', 'color: var(--jc-bad);'],
  ['.tc-icon.in_progress', 'color: var(--jc-warn);'],
  ['.tc-title', 'min-width: 0; overflow-wrap: anywhere;'],
  ['.tc-target', 'color: var(--jc-quiet); margin-left: 6px; overflow-wrap: anywhere;'],

  // the agent's plan
  ['.plan', 'flex: none; max-height: 30%; overflow-y: auto; margin: var(--jc-gap) var(--jc-pad) 0; padding: 8px 10px; border: 1px solid var(--jc-edge); border-radius: var(--jc-round); background: var(--jc-raised);'],
  ['.mismatch', 'flex: none; margin: var(--jc-gap) var(--jc-pad) 0; padding: 8px 10px; border: 1px solid var(--jc-bad); border-radius: var(--jc-round); color: var(--jc-bad);'],
  ['.user-files', 'display: flex; flex-wrap: wrap; gap: 4px; margin-top: 4px;'],
  ['.agents', 'flex: none; max-height: 40%; overflow-y: auto; margin: var(--jc-gap) var(--jc-pad) 0; padding: 8px 10px; border: 1px solid var(--jc-edge); border-radius: var(--jc-round); background: var(--jc-raised);'],
  ['.agents.agents-panel', 'flex: 1; max-height: none; min-height: 0; margin: 0; border: 0; border-radius: 0;'],
  ['.agents-title', 'font-weight: 600; margin-bottom: 4px;'],
  // 28h-bugfixes D4, the agreed mockup: every card is one grid, the fold in a 14px column and every line in the second, so all lines of a card
  // start at one edge; each tree level is indented by the fold column and its gap (18px), and the Hires and Earlier headings sit on the same edges.
  ['.hire-grid', 'display: grid; grid-template-columns: 14px minmax(0, 1fr); column-gap: 4px; row-gap: 1px; align-items: baseline;'],
  ['.hire-fold-cell', 'grid-column: 1; color: var(--jc-quiet);'],
  ['.hire-line', 'grid-column: 2; min-width: 0;'],
  ['.hire-head', 'display: flex; align-items: baseline; gap: 8px;'],
  ['.hire-head .hire-seat', 'flex: 1; min-width: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;'],
  ['.hire-head .hire-stop, .hire-head .hire-stop-all, .hire-head .hire-ask-team', 'flex: none;'],
  // 28hb-96: the line itself hides nothing. It held the agent and model control and hid what overflowed it, which cut that control's open menu
  // off entirely: the menu was in the page and nobody could see it. Only the figures after the control are cut, in a span of their own.
  ['.hire-figures', 'color: var(--jc-quiet); display: flex; align-items: baseline; white-space: nowrap;'],
  ['.hire-figures > .brain-wrap, .hire-figures > .brain-fixed', 'flex: none;'],
  ['.hire-figures-rest', 'flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: pre;'],
  ['.hire-row', 'align-items: baseline;'],
  ['.hire', 'padding-top: 3px; padding-bottom: 3px; border-top: 1px solid var(--jc-edge);'],
  ['.hire:first-of-type', 'border-top: 0;'],
  ['.hire-fold', 'font: inherit; font-size: 0.9em; font-weight: 400; padding: 0; cursor: pointer; color: var(--jc-quiet); background: none; border: 0;'],
  ['.hire-brief-label', 'color: var(--jc-quiet);'],
  ['.hire-refusal', 'grid-column: 2; margin-top: 1px;'],
  ['.hire-ended', 'grid-column: 2; margin-top: 1px;'],
  ['.hire-cmd', 'font-family: var(--jc-host-mono, ui-monospace, monospace); font-size: 0.9em; font-weight: 400; color: var(--jc-quiet);'],
  ['.hire-task', 'display: flex; align-items: baseline; gap: 8px;'],
  ['.hire-task-words', 'min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;'],
  ['.hire-new-task', 'flex: none; font-size: 0.85em; padding: 0 6px; border-radius: 8px; color: var(--jc-accent); border: 1px solid var(--jc-accent);'],
  ['.hire-step', 'grid-column: 2; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;'],
  ['.hire-facts, .hire-said', 'grid-column: 2; overflow-wrap: anywhere;'],
  ['.hire-answer, .hire-answer-input', 'overflow-wrap: anywhere; white-space: pre-wrap; padding-left: 12px;'],
  ['.hire-answer-short', 'color: var(--jc-quiet);'],
  ['.hire-opened', 'grid-column: 2; margin-top: 6px; padding-left: 10px; border-left: 2px solid var(--jc-edge); display: flex; flex-direction: column; gap: 8px;'],
  ['.hire-section', 'display: flex; flex-direction: column; gap: 2px;'],
  ['.hire-section-title', 'color: var(--jc-quiet); font-weight: 600;'],
  ['.hire-brief-text', 'white-space: pre-wrap; user-select: text;'],
  ['.hire-opened .hire-transcript', 'margin-top: 0; padding-left: 0; border-left: 0;'],
  ['.principal-calls', 'grid-column: 2; margin-top: 2px; display: flex; flex-direction: column; gap: 2px;'],
  ['.principal-calls-title', 'color: var(--jc-quiet); font-size: 0.92em; cursor: pointer;'],
  ['.hire-transcript-empty', 'color: var(--jc-quiet); font-style: italic;'],
  ['.agents-none', 'color: var(--jc-quiet); padding: 2px 0;'],
  // 28hb-135: a warning, read before the cards: what keeps an agent from loading or a seat of the working chain from being hired
  ['.agents-not-loaded', 'margin: 2px 0 4px; padding: 3px 8px; border-left: 3px solid var(--jc-warn); display: flex; flex-direction: column; gap: 2px;'],
  ['.agents-not-loaded-line', 'color: var(--jc-warn); overflow-wrap: anywhere;'],
  ['.agents-not-loaded-close', 'font: inherit; margin-left: 6px; padding: 0 4px; border: none; background: transparent; color: var(--jc-quiet); cursor: pointer;'],
  ['.agents-not-loaded-close::before', "content: '×';"],
  ['.brain-wrap', 'position: relative; display: inline-block;'],
  ['.brain-btn', 'font: inherit; font-size: 0.9em; padding: 0 6px; border-radius: 4px; cursor: pointer; color: var(--jc-quiet); background: transparent; border: 1px solid var(--jc-edge);'],
  ['.brain-btn:hover', 'background: var(--jc-mine);'],
  ['.agents-hires > summary', 'margin-top: 4px; padding: 4px 0; border-top: 1px solid var(--jc-edge); cursor: pointer; font-weight: 600; list-style: none;'],
  ['.agents-hires > summary::-webkit-details-marker', 'display: none;'],
  ['.agents-hires > summary .fold-mark::before', "content: '▸';"],
  ['.agents-hires[open] > summary .fold-mark::before', "content: '▾';"],
  ['.agents-attempts > summary', 'margin: 4px 0 0 16px; cursor: pointer; color: var(--jc-quiet); font-size: 0.92em;'],
  ['.brain-fixed','font-size: 0.9em; padding: 0 6px; color: var(--jc-quiet);'],
  // Anchored to the left of its row and capped in width and height (D54 (a)): with every model a brain offers as an entry the list is long, and
  // anchored to the right it ran off the left of the narrow panel while the entries below the window could not be reached.
  ['.brain-menu', 'position: absolute; z-index: 6; left: 0; top: 100%; min-width: 170px; width: max-content; max-width: min(340px, calc(100vw - 24px)); max-height: 60vh; overflow-y: auto; overflow-x: hidden; overflow-wrap: anywhere; margin-top: 2px; padding: 3px 0; border: 1px solid var(--jc-edge); border-radius: 6px; background: var(--jc-raised);'],
  ['.brain-menu-wait', 'padding: 3px 10px; color: var(--jc-quiet);'],
  ['.brain-item', 'padding: 3px 10px; cursor: pointer; white-space: nowrap;'],
  ['.brain-group-head', 'padding: 3px 10px; cursor: pointer; white-space: nowrap; color: var(--jc-quiet);'],
  ['.brain-group-head:hover', 'background: var(--jc-mine);'],
  ['.brain-group .brain-item', 'padding-left: 22px;'],
  ['.brain-item:hover', 'background: var(--jc-mine);'],
  ['.brain-check', 'display: inline-block; width: 1.1em; color: var(--jc-ok);'],
  ['.hire-seat', 'font-weight: 600;'],
  ['.hire-who', 'color: var(--jc-quiet);'],
  ['.hire-time', 'color: var(--jc-quiet);'],
  ['.hire-tokens', 'color: var(--jc-quiet);'],
  ['.hire-cost', 'color: var(--jc-quiet);'],
  ['.hire-row.compacting .hire-state', 'font-style: italic;'],
  ['.hire-row.stalled .hire-state', 'font-weight: 600;'],
  ['.hire-row.failed .hire-state', 'font-weight: 600;'],
  ['.hire-stop, .hire-stop-all, .hire-ask-team', 'font: inherit; font-size: 0.9em; padding: 0 8px; border-radius: 4px; cursor: pointer; color: var(--jc-text); background: transparent; border: 1px solid var(--jc-edge);'],
  // 28h-bugfixes H9 (F24): Stop all is red, from the host theme's error colour, and solid red while it waits for its second click
  // 28hb-97 (his words 2026-12-07: "Red border is ok, but the label should be normal COLOR ACCORDING TO theme"): idle, the border alone is red
  // and the label keeps the theme's text colour of the rule above; armed, it is the solid red question as before.
  ['.hire-stop-all', 'border-color: var(--jc-bad);'],
  ['.hire-stop-all.armed', 'color: var(--jc-on-accent); background: var(--jc-bad); border-color: var(--jc-bad);'],
  ['.hire-transcript-btn', 'font: inherit; font-size: 0.9em; padding: 0 8px; border-radius: 4px; cursor: pointer; color: var(--jc-text); background: transparent; border: 1px solid var(--jc-edge);'],
  ['.hire-transcript', 'margin-top: 6px; padding-left: 10px; border-left: 2px solid var(--jc-edge); max-height: 12em; overflow-y: auto; white-space: pre-wrap; user-select: text;'],
  ['.hire-role', 'font-weight: 600;'],
  ['.proposals', 'flex: none; max-height: 50%; overflow-y: auto; margin: 0 var(--jc-pad); display: flex; flex-direction: column; gap: var(--jc-gap);'],
  ['.proposal', 'padding: 8px 10px; border: 1px solid var(--jc-edge); border-radius: var(--jc-round); background: var(--jc-raised);'],
  ['.proposal-title', 'font-weight: 600; margin-bottom: 4px;'],
  ['.proposal-choices', 'display: flex; gap: 8px; margin-top: 6px;'],
  ['.proposal-choice', 'font: inherit; padding: 2px 12px; border-radius: 4px; cursor: pointer; color: var(--jc-text); background: transparent; border: 1px solid var(--jc-edge);'],
  ['.proposal-choice.accept', 'font-weight: 600;'],
  ['.history', 'flex: none; max-height: 50%; overflow-y: auto; margin: var(--jc-gap) var(--jc-pad) 0; padding: 8px 10px; border: 1px solid var(--jc-edge); border-radius: var(--jc-round); background: var(--jc-raised); display: flex; flex-direction: column; gap: 2px;'],
  ['.history-head', 'display: flex; justify-content: space-between; align-items: baseline; margin-bottom: 4px;'],
  ['.history-title', 'font-weight: 600;'],
  ['.history-close', 'font: inherit; font-size: 0.9em; padding: 0 8px; border-radius: 4px; cursor: pointer; color: var(--jc-text); background: transparent; border: 1px solid var(--jc-edge);'],
  ['.history-wait', 'color: var(--jc-quiet);'],
  ['.history-empty', 'color: var(--jc-quiet);'],
  ['.history-item', 'display: grid; grid-template-columns: var(--history-client-width, auto) minmax(0, 1fr) 8ch max-content; gap: 10px; align-items: baseline; font: inherit; text-align: left; padding: 3px 6px; border-radius: 4px; cursor: pointer; color: var(--jc-text); background: transparent; border: 1px solid transparent;'],
  ['.history-item.current', 'border-color: var(--jc-edge);'],
  ['.history-client', 'white-space: nowrap;'],
  ['.history-id', 'color: var(--jc-quiet); cursor: copy;'],
  ['.md-rendered pre', 'position: relative;'],
  ['.code-copy', 'position: absolute; top: 4px; right: 4px; font: inherit; font-size: 0.85em; padding: 0 8px; border-radius: 4px; cursor: pointer; color: var(--jc-text); background: var(--jc-ground); border: 1px solid var(--jc-edge);'],
  ['.hire-files', 'color: var(--jc-quiet);'],
  ['.hire-use', 'color: var(--jc-quiet);'],
  ['.hire-use.shell', 'color: var(--jc-text); font-weight: 600;'],
  ['.hire-exceptions', 'grid-column: 2; margin-top: 6px; padding-left: 10px; border-left: 2px solid var(--jc-edge); user-select: text; white-space: pre-wrap;'],
  ['.hire-exception', 'margin: 2px 0;'],
  ['.hire-exception-reason', 'color: var(--jc-quiet);'],
  ['.agents-earlier', 'color: var(--jc-quiet); margin-top: 6px; padding-top: 4px; border-top: 1px solid var(--jc-edge);'],
  ['.agents-earlier-title', 'font-weight: 600; padding-left: 18px;'],
  ['.agents-earlier-check', 'padding-left: 18px; overflow-wrap: anywhere;'],
  ['.agents-earlier-run > summary', 'cursor: pointer; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; list-style: none;'],
  ['.agents-earlier-run > summary::-webkit-details-marker', 'display: none;'],
  ['.agents-earlier-run > summary::before', "content: '▸'; display: inline-block; width: 18px;"],
  ['.agents-earlier-run[open] > summary::before', "content: '▾';"],
  ['.agents-earlier-more', 'font: inherit; font-size: 0.9em; padding: 0 8px; margin-top: 4px; border-radius: 4px; cursor: pointer; color: var(--jc-text); background: transparent; border: 1px solid var(--jc-edge);'],
  ['.agents-done', 'color: var(--jc-quiet); margin-top: 6px; padding-top: 4px; border-top: 1px solid var(--jc-edge);'],
  ['.agents-done-title', 'font-weight: 600; padding-left: 18px;'],
  ['.agents-done-lead > summary', 'cursor: pointer; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; list-style: none;'],
  ['.agents-done-lead > summary::-webkit-details-marker', 'display: none;'],
  ['.agents-done-lead > summary::before', "content: '▸'; display: inline-block; width: 18px;"],
  ['.agents-done-lead[open] > summary::before', "content: '▾';"],
  ['.hire-observers', 'font-size: 0.9em; color: var(--jc-quiet); margin-left: 8px;'],
  ['.hire-observers > summary', 'cursor: pointer; list-style: none;'],
  ['.hire-observers > summary::-webkit-details-marker', 'display: none;'],
  ['.hire-observer', 'padding-left: 18px; color: var(--jc-quiet);'],
  ['.history-name', 'min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;'],
  ['.history-when', 'flex: none; color: var(--jc-quiet);'],
  ['.history-more', 'font: inherit; align-self: flex-start; padding: 0 8px; border-radius: 4px; cursor: pointer; color: var(--jc-text); background: transparent; border: 1px solid var(--jc-edge);'],
  ['.plan-title', 'font-weight: 600; margin-bottom: 4px;'],
  ['.plan-entry.completed', 'color: var(--jc-quiet); text-decoration: line-through;'],

  // nothing connected yet
  ['.empty-state', 'margin: auto; display: flex; flex-direction: column; align-items: center; gap: 12px; text-align: center;'],
  ['.empty-state .actions', 'display: flex; flex-wrap: wrap; justify-content: center; gap: var(--jc-gap);'],
  ['.action-btn', 'font: inherit; padding: 5px 14px; border-radius: 4px; cursor: pointer; border: 1px solid transparent;'],
  ['.action-btn.primary', 'color: var(--jc-on-accent); background: var(--jc-accent);'],
  ['.action-btn.secondary', 'color: var(--jc-mine-text); background: var(--jc-mine);'],
  ['.action-btn:hover', 'filter: brightness(1.1);'],

  // writing: commands offered as you type /, the files attached, the pickers, the text, send
  ['.input-area', 'position: relative; flex: none; display: flex; flex-direction: column; gap: 6px; padding: 8px var(--jc-pad) var(--jc-pad); border-top: 1px solid var(--jc-edge);'],
  ['.input-area.disabled', 'opacity: 0.6;'],
  ['.slash-popup', 'display: none; position: absolute; left: var(--jc-pad); right: var(--jc-pad); bottom: 100%; max-height: 200px; overflow-y: auto; border: 1px solid var(--jc-edge); border-radius: 6px; background: var(--jc-raised); z-index: 5;'],
  ['.slash-popup.open', 'display: block;'],
  ['.slash-popup-group', 'padding: 4px 10px 2px; font-size: 0.85em; text-transform: uppercase; color: var(--jc-quiet);'],
  ['.slash-popup-item', 'display: flex; gap: 10px; padding: 4px 10px; cursor: pointer;'],
  ['.slash-popup-item.active', 'background: var(--jc-mine);'],
  ['.cmd-name', 'flex: none; font-weight: 600;'],
  ['.cmd-desc', 'min-width: 0; color: var(--jc-quiet); overflow: hidden; text-overflow: ellipsis; white-space: nowrap;'],
  ['.cmd-kind', 'color: var(--jc-quiet); font-size: 0.85em; flex-shrink: 0;'],
  ['.cmd-hint', 'color: var(--jc-quiet); font-size: 0.85em;'],
  ['.queue', 'display: flex; flex-direction: column; gap: 2px; max-height: 6em; overflow-y: auto; padding: 4px 8px; border: 1px dashed var(--jc-edge); border-radius: 6px; color: var(--jc-quiet);'],
  ['.queued', 'display: flex; align-items: baseline; gap: 8px;'],
  ['.queued-text', 'flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;'],
  ['.queued-now', 'flex: none; font: inherit; font-size: 0.9em; padding: 0 8px; border-radius: 4px; cursor: pointer; color: var(--jc-text); background: transparent; border: 1px solid var(--jc-edge);'],
  // the cross of a waiting prompt: the same cross a file's chip has
  ['.queued-drop', 'flex: none; font: inherit; line-height: 1; padding: 0 4px; border: 0; border-radius: 50%; cursor: pointer; background: transparent; color: inherit;'],
  ['.queued-drop:hover', 'background: var(--jc-edge);'],
  ['.attachments', 'display: flex; flex-wrap: wrap; gap: 4px;'],
  ['.attachment-chip', 'display: inline-flex; align-items: center; gap: 4px; padding: 1px 4px 1px 8px; border-radius: 10px; font-size: 0.9em; background: var(--jc-mine); color: var(--jc-mine-text);'],
  ['.chip-remove', 'font: inherit; line-height: 1; padding: 0 4px; border: 0; border-radius: 50%; cursor: pointer; background: transparent; color: inherit;'],
  ['.chip-remove:hover', 'background: var(--jc-edge);'],
  // a picture shown small before and after it is sent, and full size over the chat when clicked (28h D57 (b))
  ['.picture-thumb', 'padding: 0; border: 0; background: transparent; cursor: zoom-in; line-height: 0;'],
  ['.picture-thumb img', 'max-height: 48px; max-width: 96px; border-radius: 4px; object-fit: cover;'],
  ['.user-images', 'display: flex; flex-wrap: wrap; gap: 6px; margin-top: 6px;'],
  ['.user-images .picture-thumb img', 'max-height: 120px; max-width: 240px;'],
  ['.picture-full', 'position: fixed; inset: 0; z-index: 1000; display: flex; align-items: center; justify-content: center; background: var(--jc-backdrop); cursor: zoom-out;'],
  ['.picture-full img', 'max-width: 95vw; max-height: 95vh; object-fit: contain;'],
  ['.input-toolbar', 'display: flex; align-items: center;'],
  ['.picker-row', 'display: flex; flex-wrap: wrap; gap: 4px;'],
  ['.picker-wrap', 'position: relative;'],
  ['.picker-btn', 'display: inline-flex; align-items: center; gap: 4px; font: inherit; font-size: 0.9em; padding: 2px 8px; border-radius: 4px; cursor: pointer; color: var(--jc-text); background: transparent; border: 1px solid var(--jc-edge);'],
  ['.switch', 'display: inline-flex; border: 1px solid var(--jc-edge); border-radius: 4px; overflow: hidden; flex: none; font-size: 0.9em;'],
  ['.switch-part', 'font: inherit; padding: 0 8px; cursor: pointer; color: var(--jc-quiet); background: transparent; border: 0;'],
  ['.switch-part:hover', 'background: var(--jc-mine);'],
  ['.switch-part.on', 'background: var(--jc-accent); color: var(--jc-on-accent); font-weight: bold;'],
  ['.side-bar', 'display: flex; justify-content: flex-end; padding: 2px 8px;'],
  ['.side-open-btn', 'font: inherit; font-size: 0.85em; padding: 1px 8px; border-radius: 4px; cursor: pointer; color: var(--jc-quiet); background: transparent; border: 1px solid var(--jc-edge);'],
  ['.side-open-btn:hover', 'background: var(--jc-mine);'],
  ['.side-thread', 'display: flex; flex-direction: column; gap: 4px; margin: 4px 8px; padding: 6px 8px; border: 1px solid var(--jc-edge); border-radius: 6px; background: var(--jc-raised); max-height: 40%;'],
  ['.side-thread.side-panel', 'flex: 1; min-height: 0; max-height: none; height: 100%; margin: 0; border: 0; border-radius: 0;'],
  ['.side-panel .side-entries', 'flex: 1;'],
  ['.consult-agent', 'font-size: 11px; color: var(--jc-quiet);'],
  // the quiet button; every button of the Jawata Sprint Manager's page is one, whatever class it has, so none there can keep the browser's look
  ['.tool-btn, .project-view button, .project-note button', 'font: inherit; padding: 1px 8px; border-radius: 4px; cursor: pointer; color: var(--jc-text); background: transparent; border: 1px solid var(--jc-edge);'],
  ['.tool-btn:hover, .project-view button:hover, .project-note button:hover', 'background: var(--jc-mine);'],
  ['.tool-btn:disabled, .project-view button:disabled, .project-note button:disabled', 'opacity: 0.5; cursor: default;'],
  ['.principal-brain', 'color: var(--jc-quiet); font-size: 0.9em;'],
  // the input row is at the bottom of the chat and its picker at the right: the menu opens upward and leftward, so it stays in the page (D56 (f))
  ['.input-toolbar .brain-menu', 'top: auto; bottom: 100%; left: auto; right: 0; margin-top: 0; margin-bottom: 2px;'],
  ['.working', 'flex: none; display: flex; align-items: center; gap: 8px; padding: 2px var(--jc-pad); color: var(--jc-quiet);'],
  ['.working-dots i', 'display: inline-block; width: 6px; height: 6px; margin-right: 3px; border-radius: 50%; background: var(--jc-accent); animation: jc-pulse 1.2s infinite;'],
  ['.working-dots i:nth-child(2)', 'animation-delay: 0.2s;'],
  ['.working-dots i:nth-child(3)', 'animation-delay: 0.4s;'],
  ['.working-activity', 'min-width: 0; flex: 1;'],
  ['.working-activity summary', 'cursor: pointer; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;'],
  ['.working-detail', 'margin: 4px 0 0; max-height: 240px; overflow: auto; white-space: pre-wrap; overflow-wrap: anywhere; font-family: var(--jc-host-mono, ui-monospace, monospace); font-size: 0.92em;'],
  ['.side-head', 'display: flex; align-items: center; justify-content: space-between;'],
  ['.side-title', 'font-size: 0.85em; text-transform: uppercase; color: var(--jc-quiet);'],
  ['.side-close-btn', 'font: inherit; font-size: 0.85em; padding: 1px 8px; border-radius: 4px; cursor: pointer; color: var(--jc-text); background: transparent; border: 1px solid var(--jc-edge);'],
  ['.side-close-btn:hover', 'background: var(--jc-mine);'],
  ['.side-entries', 'overflow-y: auto; min-height: 0;'],
  ['.side-waiting', 'font-size: 0.85em; color: var(--jc-quiet);'],
  ['.side-composer', 'display: flex; gap: 6px; align-items: flex-end;'],
  ['.side-composer textarea', 'flex: 1; font: inherit; resize: none; color: var(--jc-field-text); background: var(--jc-field); border: 1px solid var(--jc-edge); border-radius: 4px; padding: 4px 6px;'],
  ['.side-ask-btn', 'font: inherit; padding: 3px 10px; border-radius: 4px; cursor: pointer; color: var(--jc-text); background: transparent; border: 1px solid var(--jc-edge);'],
  ['.side-ask-btn:disabled', 'opacity: 0.5; cursor: default;'],
  ['.picker-btn:hover', 'background: var(--jc-mine);'],
  ['.picker-dropdown', 'display: none; position: absolute; left: 0; bottom: 100%; min-width: 180px; max-height: 240px; overflow-y: auto; margin-bottom: 4px; border: 1px solid var(--jc-edge); border-radius: 6px; background: var(--jc-raised); z-index: 6;'],
  ['.picker-dropdown.open', 'display: block;'],
  ['.picker-dropdown-group-header', 'padding: 4px 10px; font-size: 0.85em; text-transform: uppercase; color: var(--jc-quiet);'],
  ['.picker-dropdown-item', 'display: flex; gap: 6px; padding: 4px 10px; cursor: pointer;'],
  ['.picker-dropdown-item:hover', 'background: var(--jc-mine);'],
  ['.picker-dropdown-item .check', 'flex: none; width: 1em; color: var(--jc-ok);'],
  ['.toolbar-spacer', 'flex: 1;'],
  ['.input-editor-wrap textarea', 'display: block; width: 100%; resize: none; font: inherit; padding: 6px 8px; border-radius: 4px; border: 1px solid var(--jc-edge); color: var(--jc-field-text); background: var(--jc-field);'],
  ['.input-editor-wrap textarea:focus', 'outline: 1px solid var(--jc-accent); outline-offset: -1px;'],
  ['.input-editor-wrap', 'position: relative;'],
  ['.phrase-ghost', 'position: absolute; top: 0; left: 0; right: 0; padding: 7px 9px; font: inherit; white-space: pre-wrap; overflow-wrap: break-word; overflow: hidden; pointer-events: none;'],
  ['.phrase-ghost-copy', 'color: transparent;'],
  ['.phrase-ghost-phrase', 'color: var(--jc-quiet);'],
  ['.input-send-row', 'display: flex; justify-content: flex-end; gap: var(--jc-gap);'],
  ['.send-stop-btn', 'font: inherit; padding: 4px 16px; border-radius: 4px; cursor: pointer; border: 1px solid transparent;'],
  ['.send-stop-btn.send', 'color: var(--jc-on-accent); background: var(--jc-accent);'],
  ['.send-stop-btn.stop', 'color: var(--jc-text); background: transparent; border-color: var(--jc-bad);'],
  // the ABC button left of Send/Stop and Queue, and its menu of two switches opening above it
  ['.completion-switches', 'position: relative; display: inline-flex; align-items: flex-start; gap: 6px;'],
  ['.completion-abc', 'font: inherit; font-weight: 600; padding: 4px 12px; border-radius: 4px; cursor: pointer; color: var(--jc-accent); background: transparent; border: 1px solid var(--jc-accent);'],
  ['.completion-menu', 'position: absolute; bottom: 100%; right: 0; z-index: 1; display: flex; flex-direction: column; gap: 4px; padding: 6px; border-radius: 6px; border: 1px solid var(--jc-accent); background: transparent;'],
  ['.completion-switch', 'font: inherit; text-align: left; padding: 4px 10px; cursor: pointer; color: var(--jc-text); background: transparent; border: none;'],
  ['.completion-switch[aria-checked="true"]::before', 'content: "✓ "; color: var(--jc-accent);'],

  // working, and loading an earlier session
  ['.spinner', 'width: 14px; height: 14px; border-radius: 50%; border: 2px solid var(--jc-edge); border-top-color: var(--jc-accent); animation: jc-spin 0.8s linear infinite;'],
  ['.load-overlay', 'display: none; position: absolute; inset: 0; z-index: 10; flex-direction: column; align-items: center; justify-content: center; gap: 10px; background: color-mix(in srgb, var(--jc-ground) 85%, transparent);'],
  ['.load-overlay.visible', 'display: flex;'],
  ['.page-failed', 'display: flex; flex-direction: column; align-items: flex-start; gap: 8px; padding: 16px; color: var(--jc-text);'],

  // the Jawata Sprint Manager's page (packages/project-view), one category of the Explorer: the same tokens as the chat, no colour of its own.
  // Its root scrolls by a rule of its own element; here it is given its place under a line the page says above it, and its room.
  ['.project-view', 'flex: 1 1 auto; min-height: 0; padding: var(--jc-gap) var(--jc-pad);'],
  ['.project-note', 'flex: none; margin: 0; padding: var(--jc-gap) var(--jc-pad);'],
  ['.project-note p', 'margin: 0 0 var(--jc-gap);'],
  ['.project-view h2', 'margin: var(--jc-pad) 0 4px; font-size: 1.1em; font-weight: 600;'],
  ['.project-view h3', 'margin: var(--jc-pad) 0 4px; font-size: 1em; font-weight: 600;'],
  ['.project-view p', 'margin: 4px 0;'],
  ['.project-view ul, .project-view ol', 'margin: 4px 0; padding-left: 1.4em;'],
  ['.project-view li', 'margin: 3px 0;'],
  ['.project-view button, .project-note button', 'margin: 1px 0;'],
  // the button that sends what the person just decided: the editor's own button colours, as the chat's Send has them
  ['.project-view button.primary', 'color: var(--jc-on-accent); background: var(--jc-accent); border-color: transparent;'],
  ['.project-view button.primary:hover', 'background: var(--jc-accent); filter: brightness(1.1);'],
  // a question the page asks, in the row that was clicked: set off from the row, so the click is seen to have an answer
  ['.project-view .ask', 'display: block; margin: 4px 0; padding: 6px 8px; border-left: 3px solid var(--jc-accent); border-radius: 4px; background: var(--jc-raised);'],
  ['.project-view summary', 'cursor: pointer;'],
  ['.project-view input[type="checkbox"]', 'accent-color: var(--jc-accent); vertical-align: middle;'],
];

const MOTION = `
@keyframes jc-spin { to { transform: rotate(360deg); } }
@keyframes jc-pulse { 0%, 100% { opacity: 0.25; } 50% { opacity: 1; } }
@media (prefers-reduced-motion: reduce) {
  ${SCOPE} .spinner { animation: none; }
  ${SCOPE} .working-dots i { animation: none; }
}`;

/**
 * The whole stylesheet as text.
 * @public read by the style tests, and by a host's test that the page it built holds exactly this
 */
export const CHAT_CSS = `${hostRule}\n${scoped(RULES)}\n${MOTION}\n`;

/**
 * Puts the stylesheet into a page's head and returns its element, which the one who put it there takes out again. Every page of ours
 * gets its look this way, the chat's and the Jawata Sprint Manager's, so there is one stylesheet and no second one beside it.
 */
export function installStyle(page: Document): HTMLStyleElement {
  const style = page.createElement('style');
  style.textContent = CHAT_CSS;
  page.head.appendChild(style);
  return style;
}
