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
    // 28h z168: Cursor's agent wraps a server tool's input in args beside its toolName, and a search may name only the files it was limited to
    await call('c1', 'mcp', { toolName: 'jawata-analyze', args: { filePath: '/w/src/C.java' } });
    await call('g2', 'grep', { pattern: 'floor', include: '*.md' });

    const latest = v.$('details.principal-calls-latest');
    latest.open = true;
    await v.settle(() => latest.querySelectorAll('.tool-call-inline').length === 6);
    const line = (id) => [...v.$('#tc-' + id + ' summary').querySelectorAll('.tc-title, .tc-target')].map(e => e.textContent).join('');
    assert.ok(line('r1').endsWith('Read File/w/src/A.java'), line('r1'));
    assert.ok(line('g1').endsWith('grep"roundUp" in /w/src'), line('g1'));
    assert.ok(line('r2').endsWith('Read /w/src/B.java'), 'the file is not said twice: ' + line('r2'));
    assert.ok(line('o1').endsWith('Terminal'), 'a call with no target gets none: ' + line('o1'));
    assert.ok(line('c1').endsWith('mcp/w/src/C.java'), 'a wrapped input was not read: ' + line('c1'));
    assert.ok(line('g2').endsWith('grep"floor" in *.md'), line('g2'));
  } finally { v.dispose(); }
});

test('a call line names every distinct place its input gives, each once', async () => {
  const v = await viewOn('R13', { role: 'agents' });
  try {
    await v.connect();
    await v.settle();
    const sessionId = v.sessions.getActiveSessionId();
    const call = (toolCallId, title, rawInput) => act(async () => {
      v.port.post({ type: 'sessionUpdate', sessionId, update: { sessionUpdate: 'tool_call', toolCallId, title, kind: 'search', status: 'completed', rawInput } });
    });
    await act(async () => { v.port.post({ type: 'promptStart' }); });
    await call('m1', 'grep', { pattern: 'floor', path: '/w/src', glob: '*.md' });
    await call('d1', 'Read File', { file_path: '/w/src/A.java', path: '/w/src/A.java' });

    const latest = v.$('details.principal-calls-latest');
    latest.open = true;
    await v.settle(() => latest.querySelectorAll('.tool-call-inline').length === 2);
    const line = (id) => [...v.$('#tc-' + id + ' summary').querySelectorAll('.tc-title, .tc-target')].map(e => e.textContent).join('');
    assert.ok(line('m1').endsWith('grep"floor" in /w/src *.md'), 'a glob and a path are both named: ' + line('m1'));
    assert.ok(line('d1').endsWith('Read File/w/src/A.java'), line('d1'));
    assert.equal(line('d1').split('/w/src/A.java').length - 1, 1, 'the same path is named once: ' + line('d1'));
  } finally { v.dispose(); }
});
