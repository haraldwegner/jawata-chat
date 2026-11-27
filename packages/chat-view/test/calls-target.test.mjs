// 28h z129 (c): a tool call's line says what the call looked at, so "Read File" is not the whole story.
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { act, closeDom, viewOn } from './dom.mjs';

after(closeDom);

test('a call line names the file or pattern its input gives when the title does not, and adds nothing the title already says', async () => {
  const v = await viewOn('R12', { role: 'agents' });
  try {
    await v.connect();
    await v.settle();
    const sessionId = v.sessions.getActiveSessionId();
    const call = (toolCallId, title, rawInput) => act(async () => {
      v.port.post({ type: 'sessionUpdate', sessionId, update: { sessionUpdate: 'tool_call', toolCallId, title, kind: 'read', status: 'completed', rawInput } });
    });
    await act(async () => { v.port.post({ type: 'promptStart' }); });
    await call('r1', 'Read File', { file_path: '/w/src/A.java' });
    await call('g1', 'grep', { pattern: 'roundUp', path: '/w/src' });
    await call('r2', 'Read /w/src/B.java', { file_path: '/w/src/B.java' });
    await call('o1', 'Terminal', {});

    const latest = v.$('details.principal-calls-latest');
    latest.open = true;
    await v.settle(() => latest.querySelectorAll('.tool-call-inline').length === 4);
    const line = (id) => [...v.$('#tc-' + id + ' summary').querySelectorAll('.tc-title, .tc-target')].map(e => e.textContent).join('');
    assert.ok(line('r1').endsWith('Read File/w/src/A.java'), line('r1'));
    assert.ok(line('g1').endsWith('grep"roundUp" in /w/src'), line('g1'));
    assert.ok(line('r2').endsWith('Read /w/src/B.java'), 'the file is not said twice: ' + line('r2'));
    assert.ok(line('o1').endsWith('Terminal'), 'a call with no target gets none: ' + line('o1'));
  } finally { v.dispose(); }
});
