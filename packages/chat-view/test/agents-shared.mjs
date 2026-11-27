// What the Agent Control panel tests share: R12's hire updates, how a row is read, and a view with a prompt running.
import { readFileSync } from 'node:fs';
import { act, sessionFile } from './dom.mjs';

export const hireUpdates = readFileSync(sessionFile('R12'), 'utf8').split('\n').filter(Boolean).map(l => JSON.parse(l))
  .filter(l => l.dir === 'recv' && l.msg.method === 'session/update' && ['tool_call', 'tool_call_update'].includes(l.msg.params.update.sessionUpdate))
  .map(l => l.msg.params.update);

export const title = (v) => v.$('.agents-title')?.textContent;
export const rowsOf = (v) => v.$$('.hire[data-plan-id]');
export const shape = (v) => rowsOf(v).map(r => `${r.getAttribute('data-depth')}:${r.querySelector('.hire-seat').textContent.split(' ')[0]}`);
export const post = (v, update) => act(async () => { v.port.post({ type: 'sessionUpdate', sessionId: v.sessions.getActiveSessionId(), update }); });

export async function intentsOf(v) {
  const intents = [];
  const deliver = v.port.deliver.bind(v.port);
  v.port.deliver = async (intent) => { intents.push(intent); await deliver(intent); };
  return intents;
}

export async function ready(v) {
  await v.connect();
  await v.settle();
  await act(async () => { v.port.post({ type: 'promptStart' }); });
}
