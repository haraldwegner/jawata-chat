import { useEffect, useRef, useState } from 'react';
import type { PageTransport, ViewState } from '@jawata/chat-core/view';
import { EntryList } from './Messages.js';
import { Working } from './Working.js';

/**
 * The agent and model that answer the consult, as a dropdown (28h-bugfixes H11 (B), his words: "there is no dropdown for the hires model"): it
 * names the pick stored for the consultant seat, or the agent that answered, and a pick goes to the consultant seat and answers the consult
 * from its next question.
 */
function ConsultAgentPicker({ state, send }: { state: ViewState; send: PageTransport['send'] }) {
  const [open, setOpen] = useState(false);
  const stored = state.seatChoices['consultant'];
  const label = stored ? (stored.model ? `${stored.brain} · ${stored.model}` : stored.brain) : state.consult?.agent || 'the consultant\'s agent';
  const toggle = () => {
    if (!open) { send({ type: 'listBrains' }); } // asked each time the list opens: an agent gained since shows
    setOpen(!open);
  };
  return (
    <div className="consult-agent brain-wrap">
      <button className="brain-btn" aria-haspopup="listbox" aria-expanded={open}
        title="The agent and model that answer this consult. Click to choose another: it answers from the consult's next question, and the choice is kept for the consultant, as the Seats page shows it."
        onClick={toggle}>{label + ' ▾'}</button>
      {open ? (
        <div className="brain-menu" role="listbox" aria-label="Agent for the consult">
          <div className="brain-menu-note">applies from the consult's next question</div>
          {state.brains === null ? <div className="brain-menu-wait">Loading…</div> : state.brains.map(b => {
            const name = b.model ? `${b.brain} · ${b.model}` : b.brain;
            const current = name === label;
            return (
              <div className="brain-item" role="option" aria-selected={current} tabIndex={0} key={`${b.brain}/${b.model}`}
                title={current ? `${name} answers the consult.` : `${name} answers the consult from its next question.`}
                onClick={() => { setOpen(false); if (!current) { send({ type: 'chooseConsultBrain', brain: b.brain, model: b.model }); } }}
                onKeyDown={e => { if (e.key === 'Enter') { (e.currentTarget as HTMLElement).click(); } }}>
                <span className="brain-check">{current ? '✓' : ''}</span>{name}
              </div>
            );
          })}
        </div>
      ) : null}
    </div>
  );
}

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
  return (
    <div className="side-thread side-panel" role="region" aria-label={thread ? 'Consult' : 'Side discussion'}>
      {thread ? <ConsultAgentPicker state={state} send={send} /> : null}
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
