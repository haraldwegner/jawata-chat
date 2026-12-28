import { Fragment, useCallback, useEffect, useRef, useState } from 'react';
import type { ReactElement } from 'react';
import { actionsOf, applyEdit, commentsView, editFor } from './comments-model.js';
import type { Segment } from './comments-model.js';
import type { ScreenProps } from './screen.js';

const OPEN_OPTIONS = { title: 'Open a Markdown file', extensions: ['md', 'markdown'] };

const LABELS: Record<string, string> = { accept: 'Accept', reject: 'Reject', resolve: 'Resolve' };

type Act = (offset: number, action: string) => Promise<void>;

/** One segment of the document: its text as text, each callout as the element of its kind, followed by its action buttons. */
function renderSegment(segment: Segment, index: number, act: Act, busy: boolean): ReactElement | string {
  if (segment.kind === 'text') { return segment.text; }
  const { start, mark, className, title } = segment;
  const buttons = (
    <span className="comments-actions">
      {actionsOf(mark).map((action) => (
        <button key={action} type="button" disabled={busy} onClick={() => { void act(start, action); }}>{LABELS[action]}</button>
      ))}
    </span>
  );
  const callout = mark === 'COMMENT'
    ? <span className={className} title={title}>{'💬 '}{segment.text}</span>
    : mark === 'ADDITION'
      ? <ins className={className} title={title}>{segment.text}</ins>
      : <del className={className} title={title}>{segment.text}</del>;
  return <Fragment key={index}>{callout}{buttons}</Fragment>;
}

/** The web reader of a Markdown file's critic marks: it shows the text with each comment and suggested change as a callout. It never writes. */
export function Comments({ port, handle }: ScreenProps): ReactElement {
  const [path, setPath] = useState<string | null>(null);
  const [text, setText] = useState<string>('');
  const [error, setError] = useState<string | null>(null);
  const [writeError, setWriteError] = useState<string | null>(null);
  const [busy, setBusy] = useState<boolean>(false);
  const pathRef = useRef<string | null>(null);

  const load = useCallback(async (file: string): Promise<void> => {
    try {
      const content = await port.readDocument(file);
      setText(content);
      setError(null);
    } catch (cause) {
      setError(`Could not read ${file}: ${cause instanceof Error ? cause.message : String(cause)}`);
    }
  }, [port]);

  const open = useCallback(async (): Promise<void> => {
    const chosen = await port.openDialog(OPEN_OPTIONS);
    if (chosen === null) { return; }
    pathRef.current = chosen;
    setPath(chosen);
    await load(chosen);
  }, [port, load]);

  const act = useCallback(async (offset: number, action: string): Promise<void> => {
    if (path === null) { return; }
    const edit = editFor(text, offset, action);
    if (edit === null) { return; }
    setBusy(true);
    setWriteError(null);
    try {
      await port.writeDocument(path, applyEdit(text, edit), text);
    } catch (cause) {
      setWriteError(`Could not change ${path}: ${cause instanceof Error ? cause.message : String(cause)}`);
    } finally {
      setBusy(false);
    }
    await load(path);
  }, [port, path, text, load]);

  useEffect(() => {
    handle.refresh = async (): Promise<void> => {
      if (pathRef.current !== null) { await load(pathRef.current); }
    };
  }, [handle, load]);

  const view = path !== null && error === null ? commentsView(text) : null;
  return (
    <div className="screen comments">
      <div className="comments-bar">
        {path !== null ? <code>{path}</code> : null}
        <button type="button" onClick={() => { void open(); }}>Open…</button>
      </div>
      {error !== null ? <p className="screen-error">{error}</p> : null}
      {writeError !== null ? <p className="screen-error">{writeError}</p> : null}
      {path === null ? <p>No document open. Choose a Markdown file with Open…</p> : null}
      {view !== null ? <div className="comments-doc">{view.segments.map((segment, index) => renderSegment(segment, index, act, busy))}</div> : null}
      {view !== null && view.callouts === 0 ? <p>No comments or changes in this document.</p> : null}
    </div>
  );
}
