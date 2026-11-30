import { useEffect, useRef, useState } from 'react';
import type { PageTransport, ViewState } from '@jawata/chat-core/view';
import { EntryList } from './Messages.js';
import { Working } from './Working.js';

/**
 * A side panel beside the chat, with a session of its own, so the conversation goes on and is not told: btw's (`state.side`), and the
 * consult's (`state.consult`, 28h-bugfixes 1a M7), which names the agent that answers and can send its findings back. The panel's own
 * title and close belong to the host.
 */
export function SidePanel({ state, send, thread }: { state: ViewState; send: PageTransport['send']; thread?: 'consult' }) {
  const [text, setText] = useState('');
  const field = useRef<HTMLTextAreaElement>(null);
  const side = thread ? state.consult : state.side;
  const busy = side?.processing === true;
  useEffect(() => { field.current?.focus(); }, []);
  const ask = () => {
    const body = text.trim();
    if (!body || busy) { return; }
    send({ type: 'askSide', ...(thread ? { thread } : {}), text: body });
    setText('');
  };
  const agent = thread ? state.consult?.agent : undefined;
  return (
    <div className="side-thread side-panel" role="region" aria-label={thread ? 'Consult' : 'Side discussion'}>
      {agent ? <div className="consult-agent" title="The agent and model that answer this consult. The studio's Seats page chooses them for the consultant.">{agent}</div> : null}
      <div className="side-entries">{side && side.entries.length > 0 ? <EntryList entries={side.entries} processing={busy} /> : null}</div>
      {busy ? <Working running /> : null}
      <div className="side-composer">
        <textarea ref={field} rows={2} value={text} placeholder={thread ? (side ? 'Ask the consultant further…' : 'What shall the consultant look at?') : 'Ask a side question…'} disabled={busy}
          onChange={e => setText(e.target.value)}
          onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); ask(); } }} />
        <button className="side-ask-btn" disabled={busy || !text.trim()} title={thread ? 'Sends this to the consultant (Enter)' : 'Sends the question to the side session (Enter)'} onClick={ask}>Ask</button>
        {thread ? <button className="consult-send-back" disabled={busy || !side || side.entries.length === 0}
          title="Asks the consultant for a summary of its findings and of your discussion, and sends that summary to the conversation, which answers it."
          onClick={() => send({ type: 'sendBack' })}>Send back</button> : null}
      </div>
    </div>
  );
}
