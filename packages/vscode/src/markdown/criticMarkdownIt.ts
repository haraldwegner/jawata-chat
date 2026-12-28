// The critic marks in VS Code's Markdown preview (spec D8, the callouts): a markdown-it plugin, contributed with
// markdown.markdownItPlugins. Host-free: it imports nothing but ./criticMarkup, not 'vscode'.
// The marks are read where markdown-it reads inline text: a `{` starts a mark only when the mark closes in the same paragraph.
// Inline code spans are read by markdown-it before this rule, so a mark inside them stays text; an unclosed mark stays text.
import { calloutHtml, type Mark, type MarkKind } from './criticMarkup.js';

// The minimal markdown-it object this plugin uses (there is no @types/markdown-it in the package).
export interface InlineState {
  src: string;
  pos: number;
  push(type: string, tag: string, nesting: number): { content: string };
}

export interface MarkdownItLike {
  inline: {
    ruler: {
      before(before: string, name: string, rule: (state: InlineState, silent: boolean) => boolean): void;
    };
  };
}

const STICKY: Record<MarkKind, RegExp> = {
  COMMENT: /\{>>((?:(?!\n[ \t\r]*\n)[\s\S])*?)<<\}/y,
  ADDITION: /\{\+\+((?:(?!\n[ \t\r]*\n)[\s\S])*?)\+\+\}/y,
  REMOVAL: /\{--((?:(?!\n[ \t\r]*\n)[\s\S])*?)--\}/y,
};

const KINDS: MarkKind[] = ['COMMENT', 'ADDITION', 'REMOVAL'];

/** The mark that starts at the position, or undefined when no closed mark starts there. */
function markStartingAt(src: string, pos: number): Mark | undefined {
  for (const kind of KINDS) {
    const pattern = STICKY[kind];
    pattern.lastIndex = pos;
    const match = pattern.exec(src);
    if (match) {
      return { kind, start: pos, end: pos + match[0].length, text: match[1] };
    }
  }
  return undefined;
}

/** The inline rule: a closed mark at a `{` becomes one inline HTML token of its callout. */
function criticRule(state: InlineState, silent: boolean): boolean {
  if (state.src.charAt(state.pos) !== '{') {
    return false;
  }
  const mark = markStartingAt(state.src, state.pos);
  if (!mark) {
    return false;
  }
  if (!silent) {
    state.push('html_inline', '', 0).content = calloutHtml(mark);
  }
  state.pos = mark.end;
  return true;
}

/** The plugin itself: the rule goes in before markdown-it's own text rule. */
export function criticMarkdownItPlugin(md: MarkdownItLike): void {
  md.inline.ruler.before('text', 'jawata_critic_marks', criticRule);
}

/** What VS Code's markdown extension API calls with the markdown-it object. */
export function extendMarkdownIt<T extends MarkdownItLike>(md: T): T {
  criticMarkdownItPlugin(md);
  return md;
}
