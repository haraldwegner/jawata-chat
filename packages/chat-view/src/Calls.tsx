import type { ToolCallView } from '@jawata/chat-core/view';
import { Diff } from './Messages.js';

const STATUS_ICON: Record<string, string> = { in_progress: '⟳', completed: '✓', failed: '✗' };
const STATUS_WORDS: Record<string, string> = { pending: 'waiting to start', in_progress: 'running', completed: 'completed', failed: 'failed' };
const KIND_ICON: Record<string, string> = { read: '📄', edit: '✎', delete: '🗑', move: '⇄', search: '🔍', execute: '▶', think: '💭', fetch: '🌐', switch_mode: '⇆', other: '•' };

/** A value as the person reads it: text as it is, anything else as indented JSON. */
const shown = (value: unknown): string => (typeof value === 'string' ? value : JSON.stringify(value, null, 2));

/**
 * What a call looked at, from its input, when its title does not already say it: the file or folder, or the text searched for and where
 * (28h z129 (c)). A title such as "Read File" says only which tool ran.
 */
function targetOf(tool: ToolCallView): string {
  const sent = (tool.input ?? {}) as Record<string, unknown>;
  // Cursor's agent wraps a server tool's input in args beside its toolName; the wrapped input is the one read, as the engine reads it.
  const input = (typeof sent.toolName === 'string' && sent.args !== null && typeof sent.args === 'object' ? sent.args : sent) as Record<string, unknown>;
  const text = (key: string) => (typeof input[key] === 'string' ? (input[key] as string) : '');
  // Every distinct place the input gives, in order, each once; a place the title already says is left out.
  const places = ['file_path', 'filePath', 'path', 'glob', 'include'].map(text).filter((v, i, all) => v !== '' && all.indexOf(v) === i);
  const searched = text('pattern');
  const said = (part: string) => part === '' || (tool.title ?? '').includes(part);
  const where = places.filter(p => !said(p)).join(' ');
  if (searched && !said(searched)) { return where ? `"${searched}" in ${where}` : `"${searched}"`; }
  return where;
}

function ToolBody({ tool }: { tool: ToolCallView }) {
  return (
    <div className="tc-body">
      {tool.input !== undefined && shown(tool.input) !== '{}' ? <><div className="tc-label">Input</div><pre className="tc-input">{shown(tool.input)}</pre></> : null}
      {tool.content.map((c, i) => {
        if (c.type === 'diff') { return <Diff key={i} path={c.path} oldText={c.oldText} newText={c.newText} />; }
        if (c.type === 'content' && c.content.type === 'text') { return <pre className="tc-content" key={i}>{c.content.text}</pre>; }
        if (c.type === 'terminal') { return <div className="tc-content" key={i}>Its output is in a terminal of its own.</div>; }
        return null;
      })}
      {tool.output !== undefined ? <><div className="tc-label">Output</div><pre className="tc-output">{shown(tool.output)}</pre></> : null}
    </div>
  );
}

/** A call's state as a mark: its symbol, and the word for it as the mouseover. The principal's calls and a hire's answered calls both draw it. */
export function StatusMark({ status }: { status: ToolCallView['status'] }) {
  return <span className={'tc-icon ' + status} title={STATUS_WORDS[status] ?? status}>{STATUS_ICON[status] ?? '…'}</span>;
}

/** One tool call as one line: its kind, its state and its title; opened, what went in, what it changed and what came out. */
export function Tool({ tool }: { tool: ToolCallView }) {
  return (
    <details className="tool-call-inline" id={'tc-' + tool.toolCallId}>
      <summary title="Click to see what went into this call and what came out">
        <span className="tc-kind" aria-hidden>{KIND_ICON[tool.kind] ?? KIND_ICON.other}</span>
        <StatusMark status={tool.status} />
        <span className="tc-title">{tool.title || 'Tool Call'}</span>
        {targetOf(tool) ? <span className="tc-target">{targetOf(tool)}</span> : null}
      </summary>
      <ToolBody tool={tool} />
    </details>
  );
}
