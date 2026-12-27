import { memo, useEffect, useLayoutEffect, useRef, useState } from 'react';
import DOMPurify from 'dompurify';
import { addCopyButtons } from './copy.js';
import { drawnIndices, PAGE_ENTRIES } from './entry-window.js';
import { renderMarkdown } from './markdown.js';
import { Picture } from './Picture.js';
import type { PartView, ViewState } from '@jawata/chat-core/view';

type Entry = ViewState['entries'][number];
type Turn = Extract<Entry, { kind: 'turn' }>['turn'];

// Every component that draws an earlier message is memoised (28h z66): the conversation is drawn again for each chunk of a streaming answer, and an
// entry the core did not change keeps its identity, so only the one that grew is parsed, sanitised and drawn again. Measured in a real window
// with a 2000-message session: typing while an answer streamed took 66 ms to the next frame (median) and held the page's main thread in about a
// hundred long tasks of about 100 ms.
const Markdown = memo(function Markdown({ text }: { text: string }) {
  // the core renders; sanitising is the view's, which has a DOM
  const html = DOMPurify.sanitize(renderMarkdown(text));
  const box = useRef<HTMLDivElement>(null);
  // every code block gets its copy button; the html is set again whenever the answer grows, which drops the buttons, so they are put back each time
  useLayoutEffect(() => { if (box.current) { addCopyButtons(box.current); } }, [html]);
  return <div ref={box} className="message assistant md-rendered" dangerouslySetInnerHTML={{ __html: html }} />;
});

/** How many lines of a message of his are shown before it is folded (Stage 27 (z3), his words 2026-11-19: "my replies can be long as well"). */
const FOLD_AFTER = 6;

/** About how many characters fit on one line of the chat, so a long paragraph is counted as the lines it takes on screen. */
const WRAP_AT = 100;

/**
 * What the person wrote. A message of more than {@link FOLD_AFTER} lines shows its first lines under a fade, with a button that says how many
 * lines it holds; a click opens it for good. The whole text is in the page either way, so a copy of it is always the whole message.
 */
const UserText = memo(function UserText({ text }: { text: string }) {
  const [open, setOpen] = useState(false);
  // A paragraph with no line break wraps over several lines on screen, so a line is also counted for every WRAP_AT characters (C27).
  const count = text.split('\n').reduce((lines, line) => lines + Math.max(1, Math.ceil(line.length / WRAP_AT)), 0);
  const folded = count > FOLD_AFTER && !open;
  return (
    <>
      <div className={'user-text' + (folded ? ' folded' : '')}>{text}</div>
      {folded
        ? <button type="button" className="user-more" title="Shows the whole message. Its text is there to copy either way." onClick={() => setOpen(true)}>{`Show all (${count} lines)`}</button>
        : null}
      {!folded && count > FOLD_AFTER
        ? <button type="button" className="user-more" title="Folds the message back to its first lines. Its text is there to copy either way." onClick={() => setOpen(false)}>Show less</button>
        : null}
    </>
  );
});

/** The first line the agent wrote, which is what the folded line shows of it. */
const gistOf = (text: string): string => text.trim().split('\n')[0];

const Thought = memo(function Thought({ text }: { text: string }) {
  return (
    <details className="thought-block">
      <summary title="Click to read the agent's reasoning"><span className="thought-label">Thought</span> <span className="thought-gist">{gistOf(text)}</span></summary>
      <div className="thought-content">{text}</div>
    </details>
  );
});

/** What a diff the tool made looks like: what went, then what came, under the file's name. */
export function Diff({ path, oldText, newText }: { path: string; oldText?: string | null; newText: string }) {
  return (
    <div className="tc-diff">
      <div className="tc-diff-path">{path}</div>
      <pre>
        {oldText ? oldText.replace(/\n$/, '').split('\n').map((line, i) => <span className="del" key={'d' + i}>{'- ' + line + '\n'}</span>) : null}
        {newText.replace(/\n$/, '').split('\n').map((line, i) => <span className="add" key={'a' + i}>{'+ ' + line + '\n'}</span>)}
      </pre>
    </div>
  );
}

/**
 * The parts of an answer in the order they came, without its tool calls: those are in Agent Control, below the agent that made them. `entry` is
 * the answer's absolute position in the conversation, which the page keeps as its data-entry (the window of the list and the pins use it).
 */
const TurnView = memo(function TurnView({ turn, streaming, entry }: { turn: Turn; streaming: boolean; entry: number }) {
  const parts = turn.parts.filter((p): p is Exclude<PartView, { kind: 'tool' }> => p.kind !== 'tool');
  if (parts.length === 0) { return null; }
  return (
    <div className="turn" data-entry={entry}>
      {parts.map((part, i) => {
        if (part.kind === 'thought') { return <Thought text={part.text} key={i} />; }
        return streaming && i === parts.length - 1
          ? <div className="message assistant" key={i}>{part.text}</div>
          : <Markdown text={part.text} key={i} />;
      })}
    </div>
  );
});

function EmptyState({ onConnect, onConfigure, onHistory }: { onConnect: () => void; onConfigure: () => void; onHistory: () => void }) {
  return (
    <div className="empty-state">
      <div className="sentence">No agent is connected.</div>
      <div className="actions">
        <button className="action-btn primary" title="Starts the agent that is set up for this chat and opens a session." onClick={onConnect}>Connect</button>
        <button className="action-btn secondary" title="Opens where the agent is set up." onClick={onConfigure}>Configure</button>
        <button className="action-btn secondary history-open" title="Shows the sessions the agent has, to open one without starting a new conversation." onClick={onHistory}>History</button>
      </div>
    </div>
  );
}

/** The agent's current plan, kept on screen above the conversation while the agent works. */
export function PlanBar({ plan }: { plan: NonNullable<ViewState['plan']> }) {
  return (
    <div className="plan" title="The agent's plan, as it last sent it">
      <div className="plan-title">Plan</div>
      {plan.map((e, i) => (
        <div key={i} className={'plan-entry' + (e.status === 'completed' ? ' completed' : '')}>
          {(e.status === 'completed' ? '✅' : e.status === 'in_progress' ? '🔄' : '⬜') + ' ' + e.content}
        </div>
      ))}
    </div>
  );
}

/**
 * The conversation's entries in order: what the person sent, what the agent answered, what went wrong. The side thread draws its own the same
 * way. `indices` names the entries to draw (their absolute positions, in order); absent, every entry is drawn. Each entry keeps its absolute
 * position as its key and data-entry, so an entry drawn after older ones are added keeps its identity.
 */
export function EntryList({ entries, processing, indices }: { entries: ViewState['entries']; processing: boolean; indices?: readonly number[] }) {
  const last = entries.length - 1;
  const shown = indices ?? entries.map((_, i) => i);
  return (
    <>
      {shown.map((i) => {
        const entry = entries[i];
        switch (entry.kind) {
          case 'user': return (
            <div className="message user" key={i} data-entry={i}>
              <UserText text={entry.text} />
              {entry.images && entry.images.length > 0
                ? <div className="user-images">{entry.images.map((src, j) => <Picture src={src} name={`picture ${j + 1}`} key={j} />)}</div>
                : null}
              {entry.files.length > 0 ? <div className="user-files">{entry.files.map((f, j) => <span className="attachment-chip" key={j}><span className="chip-name">{f}</span></span>)}</div> : null}
            </div>
          );
          case 'error': return <div className="message error" key={i} data-entry={i} title="The agent or the connection reported this. Sending again tries again.">{entry.message}</div>;
          case 'turn': return <TurnView turn={entry.turn} streaming={processing && i === last} entry={i} key={i} />;
        }
      })}
    </>
  );
}

/** How far from the bottom of the list counts as being at it, in pixels. */
const AT_THE_BOTTOM = 24;

/** How far from the top of the list counts as being at it, in pixels: there the older entries are drawn (28i nr-f3). */
const AT_THE_TOP = 24;

/** The absolute position of the entry a node sits in (its closest data-entry), or null when it sits in none. */
function entryIndexOf(node: Node | null): number | null {
  const element = node && node.nodeType === 1 ? node as Element : node?.parentElement ?? null;
  const holder = element?.closest('[data-entry]');
  return holder ? Number(holder.getAttribute('data-entry')) : null;
}

export function Messages({ state, onConnect, onConfigure, onHistory }: { state: ViewState; onConnect: () => void; onConfigure: () => void; onHistory: () => void }) {
  const el = useRef<HTMLDivElement>(null);
  // The list follows the output only while the person is at its bottom: once he scrolls up to read, new output leaves him where he is (28h S19-3).
  const following = useRef(true);
  const shown = useRef(0);
  // How many entries older than the newest PAGE_ENTRIES are drawn (each load adds PAGE_ENTRIES), and the entries the person pinned: an answer
  // whose thought he opened, and the entry his text selection is in. A pinned entry stays drawn until he closes it or the selection leaves it.
  const [extra, setExtra] = useState(0);
  const [openPins, setOpenPins] = useState<Set<number>>(() => new Set());
  const [selectedPin, setSelectedPin] = useState<number | null>(null);
  // A load waits until the one before it is drawn: where the list was, and how tall it was then, so the entry first seen keeps its place.
  const loading = useRef<{ top: number; height: number } | null>(null);
  useEffect(() => {
    const list = el.current;
    if (!list) { return; }
    const last = state.entries.at(-1);
    // a conversation that is shorter than the one before (another one opened) starts again at its newest entries, with no pins
    if (state.entries.length < shown.current) { setExtra(0); setOpenPins(new Set()); setSelectedPin(null); }
    // his own message takes him to the bottom, where the answer comes; so does a conversation that is shorter than the one before (another one opened)
    if (state.entries.length < shown.current || (state.entries.length > shown.current && last?.kind === 'user')) { following.current = true; }
    shown.current = state.entries.length;
    if (following.current) { list.scrollTop = list.scrollHeight; }
  }, [state.entries, state.processing]);
  // A details of an entry opened or closed pins the entry while it is open. The toggle event does not bubble, so it is heard on the way down.
  useEffect(() => {
    const list = el.current;
    if (!list) { return; }
    const onToggle = (event: Event) => {
      const index = entryIndexOf(event.target as Node);
      if (index === null) { return; }
      const open = (event.target as HTMLDetailsElement).open;
      setOpenPins(prev => {
        const next = new Set(prev);
        if (open) { next.add(index); } else { next.delete(index); }
        return next;
      });
    };
    // one selection at a time: the entry it is in is pinned, and the pin is dropped when the selection is empty or in no entry
    const onSelectionChange = () => {
      const selection = window.getSelection();
      setSelectedPin(selection && selection.rangeCount > 0 ? entryIndexOf(selection.anchorNode) : null);
    };
    list.addEventListener('toggle', onToggle, true);
    document.addEventListener('selectionchange', onSelectionChange);
    return () => {
      list.removeEventListener('toggle', onToggle, true);
      document.removeEventListener('selectionchange', onSelectionChange);
    };
  }, []);
  // The list keeps the entry it showed first where it was: it moves by the height the older entries added, before the page is painted.
  useLayoutEffect(() => {
    const list = el.current;
    const was = loading.current;
    if (!list || !was) { return; }
    list.scrollTop = was.top + (list.scrollHeight - was.height);
    loading.current = null;
  }, [extra]);
  const noticeScroll = () => {
    const list = el.current;
    if (!list) { return; }
    following.current = list.scrollHeight - list.scrollTop - list.clientHeight <= AT_THE_BOTTOM;
    // at the top, older entries are drawn, as long as there are any and no load is still waiting to be drawn
    const older = state.entries.length > PAGE_ENTRIES + extra;
    if (list.scrollTop <= AT_THE_TOP && older && !loading.current) {
      loading.current = { top: list.scrollTop, height: list.scrollHeight };
      setExtra(extra + PAGE_ENTRIES);
    }
  };
  const pinned = new Set<number>(openPins);
  if (selectedPin !== null) { pinned.add(selectedPin); }
  return (
    <div className="messages" ref={el} onScroll={noticeScroll}>
      {!state.session && state.entries.length === 0 && !state.loading ? <EmptyState onConnect={onConnect} onConfigure={onConfigure} onHistory={onHistory} /> : null}
      <EntryList entries={state.entries} processing={state.processing} indices={drawnIndices(state.entries, extra, pinned)} />
    </div>
  );
}
