import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import DOMPurify from 'dompurify';
import { addCopyButtons } from './copy.js';
import { renderMarkdown } from './markdown.js';
import { Picture } from './Picture.js';
import type { PartView, ViewIntent, ViewState } from '@jawata/chat-core/view';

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

/** The parts of an answer in the order they came, without its tool calls: those are in Agent Control, below the agent that made them. */
const TurnView = memo(function TurnView({ turn, streaming, entry }: { turn: Turn; streaming: boolean; entry?: number }) {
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
 * The conversation's entries in order: what the person sent, what the agent answered, what went wrong. The side thread draws its own the same way.
 * `from` is the position of the first entry given in the whole conversation, and `keyBase` the number the page keeps for the entry at position 0:
 * an entry's key is the two added, so it does not change while older entries are put before it or while it streams.
 */
export function EntryList({ entries, processing, from = 0, keyBase = 0 }: { entries: ViewState['entries']; processing: boolean; from?: number; keyBase?: number }) {
  const last = entries.length - 1;
  return (
    <>
      {entries.map((entry, i) => {
        const key = keyBase + from + i;
        switch (entry.kind) {
          case 'user': return (
            <div className="message user" key={key} data-entry={key}>
              <UserText text={entry.text} />
              {entry.images && entry.images.length > 0
                ? <div className="user-images">{entry.images.map((src, j) => <Picture src={src} name={`picture ${j + 1}`} key={j} />)}</div>
                : null}
              {entry.files.length > 0 ? <div className="user-files">{entry.files.map((f, j) => <span className="attachment-chip" key={j}><span className="chip-name">{f}</span></span>)}</div> : null}
            </div>
          );
          case 'error': return <div className="message error" key={key} data-entry={key} title="The agent or the connection reported this. Sending again tries again.">{entry.message}</div>;
          case 'turn': return <TurnView turn={entry.turn} streaming={processing && i === last} key={key} entry={key} />;
        }
      })}
    </>
  );
}

/** How far from the bottom of the list counts as being at it, in pixels. */
const AT_THE_BOTTOM = 24;

/** How far from the top of the list counts as the top, in pixels: an older page is asked for there (28i round 8, step 8c). */
const NEAR_TOP = 200;

/** A conversation up to this many entries is drawn whole; a longer one is drawn near the screen only. */
const WHOLE_UP_TO = 100;

/** Entries drawn at least, whatever the screen shows, so a scroll never meets an empty list. */
const AT_LEAST = 20;

/** The height an entry is given before any is measured, in pixels; after that, the mean of the measured ones. */
const GUESS_HEIGHT = 80;

/** The keys the page gives the entries it holds: `base` is the key of the entry at position 0, `shift` how many older entries came before them last. */
interface KeyBook { entries: Entry[]; base: number; shift: number }

/**
 * Records the entries the page now holds. When older entries were put before the ones held (the page's first held entry is now further in),
 * the keys move back by that many, so each entry keeps the key it had.
 */
function keepKeys(book: KeyBook, entries: Entry[]): void {
  let shift = 0;
  if (book.entries.length > 0 && entries.length > book.entries.length) {
    const added = entries.length - book.entries.length;
    if (entries[added] === book.entries[0]) { shift = added; }
  }
  book.base -= shift;
  book.shift = shift;
  book.entries = entries;
}

export function Messages({ state, onConnect, onConfigure, onHistory, send }: { state: ViewState; onConnect: () => void; onConfigure: () => void; onHistory: () => void; send: (intent: ViewIntent) => void }) {
  const el = useRef<HTMLDivElement>(null);
  // The list follows the output only while the person is at its bottom: once he scrolls up to read, new output leaves him where he is (28h S19-3).
  const following = useRef(true);
  const shown = useRef(0);
  // the slots of the entries as they were measured, by key: the entry's height plus the list's flex gap
  const heights = useRef(new Map<number, number>());
  /** The flex gap of the list at the last measurement, in pixels; 0 before the first one. */
  const gapRef = useRef(0);
  /** The first visible entry of the last layout: its key and its offsetTop then, which the next layout compares with its offsetTop now. */
  const anchor = useRef<{ key: number; top: number } | null>(null);
  const measured = useRef({ height: 0 });
  const book = useRef<KeyBook>({ entries: [], base: 0, shift: 0 });
  useMemo(() => { keepKeys(book.current, state.entries); }, [state.entries]);
  const [view, setViewState] = useState({ top: 0, size: 0 });
  const [, setRemeasure] = useState(0);

  const base = book.current.base;
  const heightsSeen = [...heights.current.values()];
  const mean = heightsSeen.length > 0 ? heightsSeen.reduce((sum, h) => sum + h, 0) / heightsSeen.length : GUESS_HEIGHT;
  const heightOf = (i: number) => heights.current.get(base + i) ?? mean;
  // The heights are slots: an entry's height plus the flex gap of the list (styles.ts), so a spacer that stands for k entries is the sum of k slots
  // less one gap, which the spacer takes itself in the list's column.

  // The entries near the screen are drawn, the others replaced by one spacer above and one below of the height they take, so the list keeps its
  // length and the person's position. The last entry is always drawn: it may be streaming.
  const n = state.entries.length;
  // the gap the slots were measured with: a spacer is one gap less than the slots it stands for
  const gap = gapRef.current;
  let from = 0;
  let to = Math.max(n - 1, 0);
  let topSpacer = 0;
  let bottomSpacer = 0;
  if (n > WHOLE_UP_TO) {
    // a prepend that the person does not follow moves the list down by what came before: the window is taken from where it will be
    const growth = book.current.shift > 0 ? Array.from({ length: book.current.shift }, (_, i) => heightOf(i)).reduce((sum, h) => sum + h, 0) : 0;
    const top = view.top + growth;
    const tops = [0];
    for (let i = 0; i < n - 1; i++) { tops.push(tops[i] + heightOf(i)); }
    const lo = top - view.size;
    const hi = top + 2 * view.size;
    from = 0;
    while (from < n - 2 && tops[from + 1] <= lo) { from++; }
    to = from;
    while (to < n - 1 && tops[to] < hi) { to++; }
    if (to - from < AT_LEAST) {
      to = Math.min(n - 1, from + AT_LEAST);
      from = Math.max(0, to - AT_LEAST);
    }
    topSpacer = from > 0 ? tops[from] - gap : 0;
    bottomSpacer = to < n - 1 ? tops[n - 1] - tops[to] - gap : 0;
  }

  // asks the core for the older turns, unless there are none or an ask is already open
  const askOlderIfWanted = () => { if (state.earlierTurns > 0 && !state.olderAsking) { send({ type: 'askOlder' }); } };

  // Once the entries change the list is checked again: a short list, or one the person has at its top, asks for the older turns (28i round 8, 8c).
  useEffect(() => {
    const list = el.current;
    if (!list) { return; }
    if ((list.scrollTop <= NEAR_TOP || list.scrollHeight <= list.clientHeight) && state.earlierTurns > 0 && !state.olderAsking) {
      send({ type: 'askOlder' });
    }
  }, [state.entries, state.earlierTurns, state.olderAsking]);

  // After each render: the heights of the entries drawn are remembered, the list follows the output or keeps the person's place when older entries
  // are put before, and its position is told to the window.
  useLayoutEffect(() => {
    const list = el.current;
    if (!list) { return; }
    let measuredNow = false;
    // the list's flex gap is read once per run; slots measured with another gap are dropped and measured again
    const parsedGap = parseFloat(getComputedStyle(list).rowGap);
    const rowGap = Number.isNaN(parsedGap) ? 0 : parsedGap;
    if (rowGap !== gapRef.current) {
      if (heights.current.size > 0) { heights.current.clear(); measuredNow = true; }
      gapRef.current = rowGap;
    }
    let anchorNode: HTMLElement | undefined;
    for (const child of Array.from(list.children)) {
      const node = child as HTMLElement;
      const key = node.dataset.entry;
      if (key === undefined) { continue; }
      const h = node.offsetHeight;
      if (h <= 0) { continue; }
      const k = Number(key);
      const slot = h + rowGap;
      if (heights.current.get(k) !== slot) { heights.current.set(k, slot); measuredNow = true; }
      if (anchor.current && anchor.current.key === k) { anchorNode = node; }
    }
    // The first visible entry is the anchor: what moved it since the last layout (a slot measured above it, a spacer that stands for undrawn entries at
    // the mean slot, older entries put before) moved the person's text, so the list is moved by the same amount. Only the difference of two offsetTop
    // readings of the same node is used, so the list's own place in the page cancels, and the person's own scrolling, which leaves offsetTop alone, is not corrected.
    const anchored = anchorNode !== undefined;
    if (anchorNode && anchor.current && !following.current) {
      const delta = anchorNode.offsetTop - anchor.current.top;
      if (delta !== 0) { list.scrollTop += delta; }
    }
    const count = state.entries.length;
    const last = state.entries.at(-1);
    // his own message takes him to the bottom, where the answer comes; so does a conversation that is shorter than the one before (another one opened)
    if (count < shown.current || (count > shown.current && last?.kind === 'user')) { following.current = true; }
    // older entries put before move the anchor by their height, which the anchor correction above has already taken; without an anchor the list's growth is used
    if (book.current.shift > 0 && !following.current && !anchored) { list.scrollTop += list.scrollHeight - measured.current.height; }
    book.current.shift = 0;
    shown.current = count;
    if (following.current) { list.scrollTop = list.scrollHeight; }
    measured.current.height = list.scrollHeight;
    // the first entry whose bottom is below the list's top edge is the anchor of the next layout
    anchor.current = null;
    for (const child of Array.from(list.children)) {
      const node = child as HTMLElement;
      if (node.dataset.entry === undefined || node.offsetHeight <= 0) { continue; }
      if (node.offsetTop + node.offsetHeight > list.scrollTop) { anchor.current = { key: Number(node.dataset.entry), top: node.offsetTop }; break; }
    }
    if (list.scrollTop !== view.top || list.clientHeight !== view.size) { setViewState({ top: list.scrollTop, size: list.clientHeight }); }
    if (measuredNow) { setRemeasure(r => r + 1); }
  });

  const noticeScroll = () => {
    const list = el.current;
    if (!list) { return; }
    following.current = list.scrollHeight - list.scrollTop - list.clientHeight <= AT_THE_BOTTOM;
    setViewState({ top: list.scrollTop, size: list.clientHeight });
    if (list.scrollTop <= NEAR_TOP) { askOlderIfWanted(); }
  };
  const earlierNote = state.olderAsking
    ? 'Loading the earlier turns…'
    : `${state.earlierTurns} earlier turn${state.earlierTurns === 1 ? '' : 's'}. Scroll up to load ${state.earlierTurns === 1 ? 'it' : 'them'}.`;
  return (
    <div className="messages" ref={el} onScroll={noticeScroll}>
      {!state.session && n === 0 && !state.loading ? <EmptyState onConnect={onConnect} onConfigure={onConfigure} onHistory={onHistory} /> : null}
      {state.earlierTurns > 0 ? <div className="earlier-turns">{earlierNote}</div> : null}
      {topSpacer > 0 ? <div className="entry-gap" style={{ height: topSpacer }} /> : null}
      {/* With nothing cut below the window the last entry stays in the same list as the others, so a finished answer is not moved to another list, and drawn again, when a new entry comes after it (28h z66). */}
      <EntryList entries={state.entries.slice(from, to < n - 1 ? to : n)} processing={to < n - 1 ? false : state.processing} from={from} keyBase={base} />
      {to < n - 1 && bottomSpacer > 0 ? <div className="entry-gap" style={{ height: bottomSpacer }} /> : null}
      {to < n - 1 ? <EntryList entries={state.entries.slice(n - 1)} processing={state.processing} from={Math.max(n - 1, 0)} keyBase={base} /> : null}
    </div>
  );
}
