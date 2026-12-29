import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { MODE_OPTION, modeOf, type ViewIntent, type ViewState } from '@jawata/chat-core/view';
import { CandidatePopup } from './CandidatePopup.js';
import { ModeSwitch, PrincipalBrainPicker, principalBrainOf } from './Pickers.js';
import { Picture } from './Picture.js';
import { useEscape } from './escape.js';
import { replaceToken, wordAtCaret } from './slash-word.js';
import { candidatesFor, correctedText, endsWordAt, greyFor, phraseKeyAction, shouldAskPhrase, takeCandidate, takeNextWord, takePhrase, typedBeforeCaret } from './word-mode.js';

/** How long the person stops typing before the core is told what the draft is. */
const DRAFT_PAUSE_MS = 250;

/** The most the text field grows to, in pixels; beyond it the field scrolls. */
const MAX_FIELD_HEIGHT = 240;

/** The groups of the `/` list, in the order shown, with what each is. The agent says which group a command is in. */
const GROUPS: { key: string; label: string; what: string }[] = [
  { key: 'command', label: 'Commands', what: 'commands of the session itself: they act on or ask about this conversation' },
  { key: 'seat', label: 'Seats', what: 'jawata\'s engineering roles: each does one narrow job' },
  { key: 'skill', label: 'Skills', what: 'procedures the agent has been taught' },
];
const groupOf = (command: { _meta?: unknown }): string => {
  const given = ((command._meta ?? {}) as Record<string, unknown>)['jawata/group'];
  return typeof given === 'string' && GROUPS.some(g => g.key === given) ? given : 'other';
};

/**
 * The input hint to show under the field for its last word: the text with its trailing blanks taken off, its last word counts only when
 * it starts with "/" and is the first character of the text or follows a blank; the command of that name, when it has a non-empty input
 * hint, answers the hint. Null when no such word is at the end, or its command has no hint.
 */
function hintOfTheLastWord(text: string, commands: readonly { name: string; input?: unknown }[]): string | null {
  const match = /(^|\s)(\/\S*)$/.exec(text.replace(/\s+$/, ''));
  if (!match) return null;
  const cmd = commands.find(c => c.name === match[2].slice(1));
  const hint = (cmd?.input as { hint?: unknown } | undefined)?.hint;
  return typeof hint === 'string' && hint !== '' ? hint : null;
}

/**
 * Whether the characters at `a` and `b` of the field's text stand on the same line as the person sees it, wrapping included. A hidden
 * mirror of the field (`data-line-mirror`) copies how the field wraps and holds its text; the two characters are wrapped in spans and
 * their `offsetTop` is compared. A position outside the text is moved to the nearest character. It depends on the field's real CSS, so a
 * change to how the field wraps is a change to this.
 */
// The mirror reads the textarea's real CSS for its wrapping. Measured 2026-11-24 (28h z65): in real Chrome, with the chat's own CSS, it agrees with the browser's own Home and End at all but 8 of 6,508 caret positions (first-line answer; the last-line answer never differed), and in a real VS Code window Up and Down move one line at a time.
function sameVisualLine(el: HTMLTextAreaElement, a: number, b: number): boolean {
  const text = el.value;
  if (text.length === 0) { return true; }
  const last = text.length - 1;
  const [first, second] = [Math.min(Math.max(a, 0), last), Math.min(Math.max(b, 0), last)].sort((x, y) => x - y);
  if (first === second) { return true; }
  const style = window.getComputedStyle(el);
  const mirror = document.createElement('div');
  mirror.setAttribute('data-line-mirror', '');
  mirror.setAttribute('aria-hidden', 'true');
  const copied = ['fontFamily', 'fontSize', 'fontWeight', 'fontStyle', 'letterSpacing', 'lineHeight', 'textTransform', 'textIndent', 'tabSize',
    'paddingTop', 'paddingRight', 'paddingBottom', 'paddingLeft', 'wordBreak'] as const;
  for (const name of copied) { mirror.style[name] = style[name]; }
  Object.assign(mirror.style, {
    position: 'absolute', visibility: 'hidden', top: '0', left: '0', height: 'auto', border: '0', boxSizing: 'border-box',
    width: el.clientWidth + 'px', whiteSpace: 'pre-wrap', overflowWrap: 'break-word',
  });
  const span = (from: number) => {
    const s = document.createElement('span');
    s.textContent = text[from];
    return s;
  };
  const one = span(first);
  const two = span(second);
  mirror.append(text.slice(0, first), one, text.slice(first + 1, second), two, text.slice(second + 1));
  document.body.appendChild(mirror);
  try { return one.offsetTop === two.offsetTop; } finally { mirror.remove(); }
}

/**
 * The ABC button of the input row and its menu: exactly two switches, the words from the person's list and the sentences from the model,
 * each sending setCompletionSwitch with the value it changes to. The menu is open while the button is pressed again.
 */
function CompletionSwitches({ switches, send }: { switches: { list: boolean; model: boolean }; send: (intent: ViewIntent) => void }) {
  const [open, setOpen] = useState(false);
  const rows: { which: 'list' | 'model'; label: string; on: boolean }[] = [
    { which: 'list', label: 'Words from my list', on: switches.list },
    { which: 'model', label: 'Sentences from the model', on: switches.model },
  ];
  return (
    <span className="completion-switches">
      <button type="button" className="completion-abc" title="Word completion: the words and the grey text" aria-expanded={open} onClick={() => setOpen(!open)}>ABC</button>
      {open ? (
        <span className="completion-menu" role="menu">
          {rows.map(row => (
            <button key={row.which} type="button" role="switch" aria-checked={row.on} className="completion-switch"
              onClick={() => send({ type: 'setCompletionSwitch', which: row.which, on: !row.on })}>{row.label}</button>
          ))}
        </span>
      ) : null}
    </span>
  );
}

export function InputArea({ state, send }: { state: ViewState; send: (intent: ViewIntent) => void }) {
  const session = state.session;
  const commands = session?.availableCommands ?? [];
  const [text, setText] = useState('');
  const [hint, setHint] = useState<string | null>(null);
  const [slashIndex, setSlashIndex] = useState(0);
  const [slashClosed, setSlashClosed] = useState(false);
  /** Esc closed the word candidates: they stay closed until a word is asked for again (3.4a B2b). */
  const [wordClosed, setWordClosed] = useState(false);
  /** Only Escape hides the grey text; it comes back when the core sends a new phrase (a changed requestId, 28i 3.7r words C). */
  const [greyClosed, setGreyClosed] = useState(false);
  /** The text last asked for as a phrase: the same text is never asked twice. */
  const lastPhraseAsk = useRef<string | null>(null);
  /** The requestId of the phrase whose correction was applied: each correction is applied once. */
  const correctedFor = useRef<number | null>(null);
  /** The text before a correction was applied, so that Backspace as the very next key puts it back. */
  const restore = useRef<{ original: string; corrected: string } | null>(null);
  /** The text before the caret that the last word request asked for: a letter typed after it never asks again. */
  const lastAsked = useRef<string | null>(null);
  /** The / button opened the list: it shows the commands whatever the field holds, and typing into the field closes it. */
  const [buttonOpen, setButtonOpen] = useState(false);
  const [brainMenuOpen, setBrainMenuOpen] = useState(false);
  /** Where the arrows stand in what the person sent before (the core's `inputHistory`, newest first): -1 is what they are typing now. */
  const [recalled, setRecalled] = useState(-1);
  /** What was being typed when the arrows began to walk, so that walking back down returns to it. */
  const typing = useRef('');
  /** A text brought back by the arrows puts the caret at its end once it is in the field. */
  const caretToEnd = useRef(false);
  /** Where the caret stands in the field: the list is keyed on the word under it (28i W7). */
  const [caret, setCaret] = useState(0);
  /** A pick that wrote text puts the caret right after the inserted command word, once the field holds it. */
  const caretAt = useRef<number | null>(null);
  const field = useRef<HTMLTextAreaElement>(null);
  /** Whether the person has typed in this page: until then, the draft the core holds (from before a reload) is what the field takes. */
  const touched = useRef(false);

  useEffect(() => {
    if (!touched.current && state.draft && text === '') { setText(state.draft); }
  }, [state.draft]);
  // a cleared chat or a new conversation takes the draft with it; moving the chat to another place, or reloading it, does not
  const resets = useRef(state.draftResets);
  useEffect(() => {
    if (state.draftResets === resets.current) { return; }
    resets.current = state.draftResets;
    touched.current = false;
    setRecalled(-1);
    setText('');
  }, [state.draftResets]);
  // a new phrase (a changed requestId) shows its grey text again; only Escape hides it (28i 3.7r words C)
  useEffect(() => { setGreyClosed(false); }, [state.phrase?.requestId]);
  /**
   * A typo correction the core sent for the phrase is applied to the field once, when the field still holds the text the phrase
   * was asked for. The typed text is remembered, so that Backspace as the very next key puts it back (28i 3.7r words C).
   */
  useEffect(() => {
    const phrase = state.phrase;
    if (!phrase || phrase.correction === null || phrase.requestId === correctedFor.current || text !== phrase.typed) { return; }
    correctedFor.current = phrase.requestId;
    const corrected = correctedText(phrase.typed, phrase.correction);
    if (corrected === null) { return; }
    touched.current = true;
    caretAt.current = corrected.length;
    restore.current = { original: phrase.typed, corrected };
    setText(corrected);
  }, [state.phrase]);
  // the core keeps what is typed, a moment after the person stops, so a reloaded page has it back
  useEffect(() => {
    if (!touched.current) { return; }
    const timer = setTimeout(() => send({ type: 'keepDraft', text }), DRAFT_PAUSE_MS);
    return () => clearTimeout(timer);
  }, [text]);

  // the text field is as tall as its text, up to a limit: nobody has to drag it larger
  useLayoutEffect(() => {
    const el = field.current;
    if (!el) { return; }
    el.style.height = 'auto';
    el.style.height = Math.min(el.scrollHeight, MAX_FIELD_HEIGHT) + 'px';
    if (caretToEnd.current) { caretToEnd.current = false; el.setSelectionRange(el.value.length, el.value.length); }
    if (caretAt.current !== null) { el.setSelectionRange(caretAt.current, caretAt.current); caretAt.current = null; }
    setCaret(el.selectionStart);
  }, [text]);

  // the word under the caret: the list is keyed on its token, not on the whole field (28i W7, R7, R8)
  const slashWord = wordAtCaret(text, caret);
  const byButton = buttonOpen && !slashClosed;
  // the / button: the slash word at the caret, else the first word of a text that starts with "/", else no target (every command)
  const buttonTarget = slashWord.token.startsWith('/') ? slashWord : (text.startsWith('/') ? wordAtCaret(text, 0) : null);
  // the target a pick writes to: the button's, or (typing) the slash word under the caret
  const target = byButton ? buttonTarget : (slashWord.token.startsWith('/') ? slashWord : null);
  const matching = commands.length === 0 || slashClosed ? []
    : target ? commands.filter(c => c.name.toLowerCase().startsWith(target.token.slice(1).toLowerCase()))
    : byButton ? commands
    : [];
  // grouped, in the order of the groups; within a group, in the order the agent sent them
  const order = [...GROUPS.map(g => g.key), 'other'];
  const filtered = [...matching].sort((a, b) => order.indexOf(groupOf(a)) - order.indexOf(groupOf(b)));
  // 28h D57 (h): / in a session the agent sent no commands for says so in one sentence, instead of showing nothing
  const noCommands = (slashWord.token === '/' || byButton) && commands.length === 0 && !slashClosed && !!session;
  const slashOpen = filtered.length > 0 || noCommands;
  // Esc closes the list wherever the focus is, as the topmost open thing (his words, 2026-11-17 and 2026-11-18)
  useEscape(slashOpen, () => setSlashClosed(true));
  const disabled = !session || state.loading;
  // the word candidates for the word at the caret: none while the slash list owns the word, or Esc closed them (3.4a B2b)
  const wordRows = disabled || wordClosed || slashOpen || slashWord.token.startsWith('/') ? [] : candidatesFor(state.completion, text, caret);
  useEscape(wordRows.length > 0, () => setWordClosed(true));
  // the grey rest of the live phrase, drawn after the caret at the end of the text (28i 3.7r words C)
  const phrase = disabled || greyClosed ? '' : greyFor(state.completionSwitches, state.phrase, text, caret, false);

  const openSide = (question?: string) => {
    send({ type: 'openSide', ...(question ? { text: question } : {}) });
  };

  /** What is in the field becomes the side discussion's first message: the button and the shortcut are the same act (D53 (b)). */
  const askFromTheField = () => {
    const question = text.trim();
    if (question) {
      touched.current = true;
      send({ type: 'keepDraft', text: '' });
      setText('');
    }
    openSide(question || undefined);
  };

  const submit = (value: string) => {
    const body = value.trim();
    if (!body) { return; }
    // `/btw` is the side discussion: what follows it is its first question, and it is not sent to this conversation
    const btw = /^\/btw(?:\s+([\s\S]*))?$/.exec(body);
    if (btw) {
      openSide(btw[1]?.trim());
      touched.current = true;
      send({ type: 'keepDraft', text: '' });
      setText('');
      setHint(null);
      return;
    }
    // `/consult` opens the consultant in a side panel of its own (28h-bugfixes 1a M7): the topic is not sent to this conversation
    const consult = /^\/consult(?:\s+([\s\S]*))?$/.exec(body);
    if (consult) {
      const topic = consult[1]?.trim();
      send({ type: 'openSide', thread: 'consult', ...(topic ? { text: topic } : {}) });
      touched.current = true;
      send({ type: 'keepDraft', text: '' });
      setText('');
      setHint(null);
      return;
    }
    const files = state.attachments.map(a => a.path);
    send({ type: 'sendPrompt', text: body, ...(files.length > 0 ? { files } : {}) });
    setRecalled(-1);
    touched.current = true;
    send({ type: 'keepDraft', text: '' });
    setText('');
    setHint(null);
  };

  /**
   * The Memorize button (28h z69, replacing z58's btw button): `/memorize` is sent to this conversation, because it works on what this
   * conversation learned, with what is in the field after it as the thing to remember. `/btw` stays the side discussion's word.
   */
  const memorize = () => {
    const thought = text.trim().replace(/^\/memorize\s*/, '');
    send({ type: 'sendPrompt', text: thought ? '/memorize ' + thought : '/memorize' });
    setRecalled(-1);
    touched.current = true;
    send({ type: 'keepDraft', text: '' });
    setText('');
    setHint(null);
  };

  const pick = (name: string) => {
    setSlashClosed(true);
    setButtonOpen(false);
    const cmd = commands.find(c => c.name === name);
    if (!cmd) { return; }
    if (target) {
      // only the target word is replaced: the text before and after it is kept as it is (28i W7)
      const after = text.slice(target.start + target.token.length);
      const onlyBlanks = text.slice(0, target.start).trim() === '' && after.trim() === '';
      if (onlyBlanks && !cmd.input) { submit('/' + cmd.name); return; }
      const word = '/' + cmd.name + (after === '' && cmd.input ? ' ' : '');
      caretAt.current = target.start + word.length;
      setText(replaceToken(text, target.start, target.token, word));
      setHint(cmd.input ? (cmd.input as { hint?: string }).hint || 'Type input...' : null);
      return;
    }
    // a sentence in the field stays after the command: for "/ref some words" the first word is replaced, what follows it is kept
    const sentence = (text.startsWith('/') ? text.slice(1).replace(/^\S*/, '') : text).trim();
    if (sentence) {
      setText('/' + cmd.name + ' ' + sentence);
      setHint(cmd.input ? (cmd.input as { hint?: string }).hint || 'Type input...' : null);
      return;
    }
    if (cmd.input) {
      setText('/' + cmd.name + ' ');
      setHint((cmd.input as { hint?: string }).hint || 'Type input...');
    } else {
      submit('/' + cmd.name);
    }
  };

  /** Asks the engine for the candidates of the word after `before`, once per word: the one place a word request is sent (3.4a B2b). */
  const askWord = (before: string) => {
    lastAsked.current = before;
    setWordClosed(false);
    send({ type: 'completeWords', before });
  };

  /** Tab takes the marked word: the typed letters are replaced by it and a blank, and the next word is asked for (3.4a B2b). */
  const takeWord = (word: string) => {
    const next = takeCandidate(text, caret, word);
    touched.current = true;
    caretAt.current = next.caret;
    setText(next.text);
    setSlashIndex(0);
    askWord(next.text.slice(0, next.caret));
  };

  /**
   * The key handler of the field. While grey text shows at the end of the text, Tab takes its next word and Shift+Tab the whole of
   * it (amended 2026-12-27): Ctrl+Right and the Right arrow no longer take it. A Tab that the word or slash list owns keeps its
   * usual meaning there. Every other key closes the grey text first.
   */
  const onKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    // Backspace as the very next key after a correction puts the typed text back, with the caret at its end, and hides the grey text
    // (28i 3.7r words C); any other key forgets the remembered correction.
    const remembered = restore.current;
    restore.current = null;
    if (e.key === 'Backspace' && !e.ctrlKey && !e.altKey && !e.metaKey && !e.shiftKey && remembered !== null && text === remembered.corrected) {
      e.preventDefault();
      touched.current = true;
      caretAt.current = remembered.original.length;
      setText(remembered.original);
      setGreyClosed(true);
      return;
    }
    // Tab takes the next word of the grey phrase and Shift+Tab the whole of it, at the end of the text with no selection (3.4b C2, amended
    // 2026-12-27); no request follows either. A Tab that a word or slash list owns is not here: phraseKeyAction gives null for it.
    const phraseAction = phraseKeyAction(e, phrase !== '', wordRows.length > 0 || filtered.length > 0);
    if (phraseAction !== null) {
      const el = e.currentTarget;
      if (el.selectionStart === el.selectionEnd && el.selectionEnd === el.value.length) {
        e.preventDefault();
        if (phraseAction === 'whole') {
          const next = takePhrase(text, phrase);
          touched.current = true;
          caretAt.current = next.caret;
          setText(next.text);
        } else {
          const next = takeNextWord(text, phrase);
          touched.current = true;
          caretAt.current = next.caret;
          setText(next.text);
        }
        return;
      }
    }
    // Escape hides the grey text and leaves the lists their own Escape (28i 3.7r words C)
    if (e.key === 'Escape' && phrase !== '') { setGreyClosed(true); }
    if ((e.ctrlKey || e.metaKey) && e.altKey && e.key.toLowerCase() === 's') {
      e.preventDefault();
      askFromTheField(); // the editor's own binding only opens the panel: it cannot read this field
      return;
    }
    // Ctrl+Space asks for the word at the caret on purpose: the one request outside "once per word" (3.4a B2b)
    if (e.ctrlKey && e.key === ' ' && !disabled && !slashWord.token.startsWith('/')) {
      e.preventDefault();
      const el = e.currentTarget;
      const { start, typed } = typedBeforeCaret(el.value, el.selectionStart);
      setWordClosed(false);
      send({ type: 'completeWords', before: el.value.slice(0, start), ...(typed ? { prefix: typed } : {}) });
      return;
    }
    if (noCommands && e.key === 'Escape') { e.preventDefault(); setSlashClosed(true); return; }
    if (filtered.length > 0) {
      if (e.key === 'ArrowDown') { e.preventDefault(); setSlashIndex(i => Math.min(i + 1, filtered.length - 1)); return; }
      if (e.key === 'ArrowUp') { e.preventDefault(); setSlashIndex(i => Math.max(i - 1, 0)); return; }
      if (e.key === 'Tab' || (e.key === 'Enter' && !e.shiftKey)) { e.preventDefault(); pick(filtered[slashIndex]?.name ?? ''); return; }
      if (e.key === 'Escape') { e.preventDefault(); setSlashClosed(true); return; }
    }
    // the word candidates: Enter is not here, so it sends the field as typed; no digit key is handled anywhere (3.4a B2b)
    if (wordRows.length > 0) {
      if (e.key === 'ArrowDown') { e.preventDefault(); setSlashIndex(i => Math.min(i + 1, wordRows.length - 1)); return; }
      if (e.key === 'ArrowUp') { e.preventDefault(); setSlashIndex(i => Math.max(i - 1, 0)); return; }
      if (e.key === 'Tab') { e.preventDefault(); takeWord(wordRows[Math.min(slashIndex, wordRows.length - 1)]); return; }
      if (e.key === 'Escape') { e.preventDefault(); setWordClosed(true); return; }
    }
    if ((e.key === 'ArrowUp' || e.key === 'ArrowDown') && !e.shiftKey && !e.altKey && !e.ctrlKey && !e.metaKey && walkHistory(e)) { return; }
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      submit(text);
    }
  };

  /**
   * Up and down walk what the person sent before, newest first (D56 (g)): up only with the caret on the first line and down only on the
   * last, so a text of several lines is still moved through as usual. A key the history used is kept from the rest of the page; one it did
   * not use (no earlier message, the end of the walk, a selection) is left to the field. True when the history used it.
   */
  const walkHistory = (e: React.KeyboardEvent<HTMLTextAreaElement>): boolean => {
    const el = e.currentTarget;
    if (el.selectionStart !== el.selectionEnd) { return false; }
    const history = state.inputHistory;
    let next: number;
    if (e.key === 'ArrowUp') {
      if (el.value.slice(0, el.selectionStart).includes('\n') || recalled + 1 >= history.length) { return false; }
      // the first line as the person sees it: a draft that wraps is moved through a line at a time before the history is walked
      // certainly on the first line: the character after the caret is there; at a wrap point the caret may be drawn at the end of the line above or
      // at the start of the next, nothing in the field says which, so the field moves it (28h z65)
      if (!sameVisualLine(el, 0, el.selectionStart)) { return false; }
      if (recalled === -1) { typing.current = text; }
      next = recalled + 1;
    } else {
      if (el.value.slice(el.selectionEnd).includes('\n') || recalled === -1) { return false; }
      // certainly on the last line: the character before the caret is there (28h z65)
      if (!sameVisualLine(el, el.selectionEnd - 1, el.value.length - 1)) { return false; }
      next = recalled - 1;
    }
    e.preventDefault();
    e.stopPropagation();
    setRecalled(next);
    touched.current = true;
    caretToEnd.current = true;
    setSlashClosed(true); // a command brought back is text to send again, not a list to choose from
    setText(next === -1 ? typing.current : history[next]);
    return true;
  };

  const mode = session ? modeOf(session) : null;
  const brain = principalBrainOf(session);

  /** A picture pasted into the field is attached; anything else is pasted as usual. */
  const onPaste = (e: React.ClipboardEvent<HTMLTextAreaElement>) => {
    const item = [...e.clipboardData.items].find(i => i.kind === 'file' && i.type.startsWith('image/'));
    const file = item?.getAsFile();
    if (!item || !file) { return; }
    e.preventDefault();
    const reader = new FileReader();
    reader.onload = () => {
      const data = String(reader.result).split(',')[1] ?? '';
      send({ type: 'attachPasted', name: file.name || 'screenshot.png', mimeType: item.type, data });
    };
    reader.readAsDataURL(file);
  };

  /** Show the list of seats and skills, as typing `/` does. */
  const openList = () => {
    touched.current = true;
    setButtonOpen(true);
    setSlashClosed(false);
    setSlashIndex(0);
    field.current?.focus();
  };

  const placeholder = hint ?? (commands.length > 0 ? 'Type a message or / for commands...' : 'Type a message...');
  const wordHint = hintOfTheLastWord(text, commands);

  return (
    <div className={'input-area' + (disabled ? ' disabled' : '')}>
      <CandidatePopup
        open={slashOpen || wordRows.length > 0}
        notice={noCommands ? 'The agent sent no commands for this session, so there is nothing to pick here.' : null}
        rows={slashOpen ? filtered.map((c, i) => ({
          key: c.name,
          name: '/' + c.name,
          description: c.description,
          kind: typeof ((c._meta ?? {}) as Record<string, unknown>)['jawata/group'] === 'string' ? String(((c._meta ?? {}) as Record<string, unknown>)['jawata/group']) : undefined,
          heading: i === 0 || groupOf(filtered[i - 1]) !== groupOf(c) ? GROUPS.find(g => g.key === groupOf(c)) ?? { label: 'Other', what: 'commands the agent did not sort into a group' } : undefined,
        })) : wordRows.map(word => ({ key: word, name: word, description: '' }))}
        active={slashOpen ? slashIndex : Math.min(slashIndex, wordRows.length - 1)}
        onPick={slashOpen ? pick : takeWord}
        onHover={setSlashIndex}
      />
      {state.attachments.length > 0 ? (
        <div className="attachments">
          {state.attachments.map(a => (
            <span className="attachment-chip" key={a.path} title={a.path}>
              {a.image ? <Picture src={a.image} name={a.name} /> : null}
              <span className="chip-name">{a.name}</span>
              <button className="chip-remove" aria-label={`Remove ${a.name}`} title="Take this file out of the next prompt" onClick={() => send({ type: 'detachFile', path: a.path })}>×</button>
            </span>
          ))}
        </div>
      ) : null}
      {state.queued.length > 0 ? (
        <div className="queue" title="These are sent, one after another, when the answer ends">
          {state.queued.map((q, i) => (
            <div className="queued" key={q.id}>
              <span className="queued-text" title={q.text}>{q.text}{q.files.length > 0 ? ` (+${q.files.length} file${q.files.length === 1 ? '' : 's'})` : ''}</span>
              {i === 0 ? <button className="queued-now" title="Stops the running answer and sends this now" onClick={() => send({ type: 'sendNow' })}>Send now</button> : null}
              {/* every waiting prompt can be taken out again, whoever put it there: typed here, or sent by a button outside the chat (28i R1.1 D25) */}
              <button className="queued-drop" aria-label={`Take out the waiting prompt: ${q.text}`} title="Takes this prompt out of the queue: it is not sent" onClick={(e) => { if (e.detail <= 1) send({ type: 'dropQueued', id: q.id }); }}>×</button>
            </div>
          ))}
        </div>
      ) : null}
      <div className="input-toolbar">
        <div className="picker-row">
          {mode ? <ModeSwitch team={mode.team} onPress={value => send({ type: 'setConfigOption', configId: MODE_OPTION, value })} /> : null}
          <button className="tool-btn" disabled={disabled} title="Attach a file or picture to your next message. You can also paste a screenshot into the field." onClick={() => send({ type: 'chooseFiles' })}>+</button>
          <button className="tool-btn" disabled={disabled} title="Lists the seats and skills you can start. Typing / does the same." onClick={openList}>/</button>
          <button className="tool-btn" disabled={disabled} title="Opens the btw panel on the right, a separate conversation with its own agent. This one goes on and is not told. Ctrl+Alt+S."
            onClick={askFromTheField}>Side question</button>
          <button className="tool-btn memorize-btn" disabled={disabled}
            title="Runs /memorize in this conversation: it stores what the session learned that is worth keeping. Text in the field is passed along as the thing to remember."
            onClick={memorize}>Memorize</button>
          <button className="tool-btn new-conversation-btn" disabled={state.loading}
            title="Starts a new session with the same agent. The conversation now shown stays in the agent's session list: History opens it again."
            onClick={() => send({ type: 'newConversation' })}>New session</button>
        </div>
        <span className="toolbar-spacer" />
        {brain ? <PrincipalBrainPicker brain={brain} open={brainMenuOpen} onToggle={() => setBrainMenuOpen(o => !o)} send={send} className="principal-brain" /> : null}
      </div>
      <div className="input-editor-wrap">
        <textarea ref={field} placeholder={placeholder} rows={2} value={text} disabled={disabled}
          onChange={e => { touched.current = true; setRecalled(-1); restore.current = null;
            // the live phrase is asked for the first letters, and again after a diverging word ends in a blank; asked once per text
            const caretNow = e.target.selectionStart;
            if (!disabled && shouldAskPhrase(state.phrase, e.target.value, caretNow) && e.target.value !== lastPhraseAsk.current) {
              lastPhraseAsk.current = e.target.value;
              send({ type: 'completePhrase', typed: e.target.value });
            }
            // a word ended by a blank asks for its candidates, once: a letter never asks (3.4a B2b)
            if (!disabled && endsWordAt(text, e.target.value, caretNow) && e.target.value.slice(0, caretNow) !== lastAsked.current) { askWord(e.target.value.slice(0, caretNow)); }
            setText(e.target.value); setSlashClosed(false); setButtonOpen(false); setSlashIndex(0); if (!/(^|\s)\//.test(e.target.value)) { setHint(null); } }}
          onKeyDown={onKeyDown} onPaste={onPaste} onSelect={e => setCaret(e.currentTarget.selectionStart)}
          onKeyUp={e => setCaret(e.currentTarget.selectionStart)} onClick={e => setCaret(e.currentTarget.selectionStart)} />
        {phrase !== '' ? <div className="phrase-ghost" aria-hidden="true"><span className="phrase-ghost-copy">{text}</span><span className="phrase-ghost-phrase">{phrase}</span></div> : null}
        {wordHint !== null ? <div className="cmd-hint">{wordHint}</div> : null}
      </div>
      <div className="input-send-row">
        <CompletionSwitches switches={state.completionSwitches} send={send} />
        {state.processing ? <button className="send-stop-btn stop" title="Stop the running answer (Esc)" onClick={() => send({ type: 'cancelTurn' })}>■ Stop</button> : null}
        <button className="send-stop-btn send" title={state.processing ? 'Send when the answer ends (Enter)' : 'Send (Enter)'} onClick={() => submit(text)}>{state.processing ? 'Queue' : 'Send'}</button>
      </div>
    </div>
  );
}
