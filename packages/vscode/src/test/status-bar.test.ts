import * as assert from 'assert';
import type { SessionManager } from '@jawata/chat-core';
import { StatusBar, statusLine } from '../ui/StatusBar';

suite('the status bar item (D54 (j))', () => {
  test('says jawata in words and carries no built-in icon when it is not failed', () => {
    for (const line of [statusLine(false, undefined), statusLine(false, 'jawata')]) {
      assert.ok(line.text.startsWith('jawata chat: '), line.text);
      assert.ok(!line.text.includes('$('), `no icon in "${line.text}"`);
    }
  });

  test('names the agent it is connected to, and says when it is not connected', () => {
    assert.strictEqual(statusLine(false, 'jawata').text, 'jawata chat: jawata');
    assert.strictEqual(statusLine(false, undefined).text, 'jawata chat: not connected');
  });

  test('a failure keeps the error mark, because it is a warning', () => {
    assert.ok(statusLine(true, 'jawata').text.startsWith('$(error)'));
  });

  test('28h-bugfixes 1a M6: says which agent could not be loaded and why, until it loads again', () => {
    const heard = new Map<string, ((...args: unknown[]) => void)[]>();
    const sessions = {
      on: (event: string, listener: (...args: unknown[]) => void) => { heard.set(event, [...(heard.get(event) ?? []), listener]); },
      getActiveSession: () => ({ agentDisplayName: 'jawata' }),
    };
    const say = (event: string, ...args: unknown[]) => { for (const listener of heard.get(event) ?? []) { listener(...args); } };
    const item = { text: '', tooltip: '' as string | undefined, command: undefined as string | undefined, backgroundColor: undefined as unknown, show: () => { }, dispose: () => { } };
    const bar = new StatusBar(sessions as unknown as SessionManager, item as never);
    const why = 'The brain could not be loaded: it did not open a session: Authentication required.\nRun its own login in a terminal.';

    say('load-error', 's1', 'main', why);
    assert.ok(item.text.startsWith('$(error) jawata chat: main: The brain could not be loaded'), item.text);
    assert.ok(!item.text.includes('\n') && item.text.length <= 130, `the line is not one short line: ${item.text}`);
    assert.ok(String(item.tooltip).includes('Run its own login'), String(item.tooltip));
    say('load-error', 's1', 'developer', 'Joe · developer: The brain could not be loaded: no such program');
    assert.ok(item.text.includes('Joe · developer'), item.text);
    say('active-session-changed', 's1');
    assert.ok(item.text.startsWith('$(error)'), 'switching chats took the failure away');
    say('load-error', 's1', 'developer', '');
    assert.ok(item.text.includes('main: '), item.text);
    say('load-error', 's1', 'main', '');
    assert.strictEqual(item.text, 'jawata chat: jawata');

    say('agent-error', 'a1', new Error('spawn /opt/no-such ENOENT'));
    say('agent-closed', 'a1', 1);
    assert.ok(item.text.includes('ENOENT'), `the process failure was dropped: ${item.text}`);
    say('agent-connected', 'jawata');
    assert.strictEqual(item.text, 'jawata chat: jawata');
    bar.dispose();
  });

  test('28h-bugfixes 1a M8: an agent that did not answer an open stays said until the person writes again', () => {
    const heard = new Map<string, ((...args: unknown[]) => void)[]>();
    const sessions = {
      on: (event: string, listener: (...args: unknown[]) => void) => { heard.set(event, [...(heard.get(event) ?? []), listener]); },
      getActiveSession: () => ({ agentDisplayName: 'jawata' }),
    };
    const say = (event: string, ...args: unknown[]) => { for (const listener of heard.get(event) ?? []) { listener(...args); } };
    const item = { text: '', tooltip: '' as string | undefined, command: undefined as string | undefined, backgroundColor: undefined as unknown, show: () => { }, dispose: () => { } };
    const bar = new StatusBar(sessions as unknown as SessionManager, item as never);
    say('open-timeout', 'the agent did not answer within 10 seconds');
    say('agent-closed', 'a1', 0);
    say('agent-connected', 'jawata');
    assert.ok(item.text.includes('did not answer'), `the replacement session took the line away: ${item.text}`);
    say('prompted');
    assert.strictEqual(item.text, 'jawata chat: jawata');
    bar.dispose();
  });
});

// 28i R1.2 round 8 step 8f, ruling 42: a status-bar notice leaves with its hire, and carries a close control.
suite('the status notice leaves with its hire and has a close control (8f)', () => {
  /** A bar over a fake session manager that the test speaks to, a fake item and a fake close control that record their calls. */
  const rig = () => {
    const heard = new Map<string, ((...args: unknown[]) => void)[]>();
    const sessions = {
      on: (event: string, listener: (...args: unknown[]) => void) => { heard.set(event, [...(heard.get(event) ?? []), listener]); },
      getActiveSession: () => ({ agentDisplayName: 'jawata' }),
    };
    const say = (event: string, ...args: unknown[]) => { for (const listener of heard.get(event) ?? []) { listener(...args); } };
    const item = { text: '', tooltip: '' as string | undefined, command: undefined as string | undefined, backgroundColor: undefined as unknown, show: () => { }, dispose: () => { } };
    const closeCalls: string[] = [];
    const closeItem = {
      text: '', tooltip: '' as string | undefined, command: undefined as string | undefined,
      show: () => { closeCalls.push('show'); }, hide: () => { closeCalls.push('hide'); }, dispose: () => { },
    };
    const bar = new StatusBar(sessions as unknown as SessionManager, item as never, closeItem as never);
    const hire = (planId: string, seat: string, state: string, parentPlanId?: string) =>
      say('hire-card', 's1', { planId, seat, state, ...(parentPlanId ? { parentPlanId } : {}) });
    return { say, item, closeItem, closeCalls, bar, hire };
  };

  test('a failed hire card keeps the seat notice; a running card of another planId of the seat takes it away and hides the close control', () => {
    const { say, item, closeCalls, bar, hire } = rig();
    say('load-error', 's1', 'developer', 'Cursor is not logged in');
    assert.ok(item.text.startsWith('$(error)'), item.text);
    hire('F', 'developer', 'failed');
    assert.ok(item.text.startsWith('$(error)'), 'a failed card of the seat took its own notice away');
    hire('R', 'developer', 'running');
    assert.strictEqual(item.text, 'jawata chat: jawata');
    assert.strictEqual(closeCalls.at(-1), 'hide', 'the close control stayed after the notice went');
    bar.dispose();
  });

  test('a main notice is not taken away by a running card of seat developer', () => {
    const { say, item, bar, hire } = rig();
    say('load-error', 's1', 'main', 'no model');
    hire('R', 'developer', 'running');
    assert.ok(item.text.includes('main: no model'), item.text);
    bar.dispose();
  });

  test('a failed hire of the seat is handled when its lead ends: the lead running keeps the notice, the lead done takes it away', () => {
    const { say, item, bar, hire } = rig();
    hire('F', 'developer', 'failed', 'L');
    say('load-error', 's1', 'developer', 'Cursor is not logged in');
    hire('L', 'lead', 'running');
    assert.ok(item.text.startsWith('$(error)'), 'a lead still running took the notice away');
    hire('L', 'lead', 'done');
    assert.strictEqual(item.text, 'jawata chat: jawata');
    bar.dispose();
  });

  test('close() takes the notice away, clears the background and hides the close control', () => {
    const { say, item, closeCalls, bar } = rig();
    say('load-error', 's1', 'developer', 'Cursor is not logged in');
    bar.close();
    assert.strictEqual(item.text, 'jawata chat: jawata');
    assert.strictEqual(item.backgroundColor, undefined);
    assert.strictEqual(closeCalls.at(-1), 'hide');
    bar.dispose();
  });

  test('while a notice shows, the close control is shown with the close icon, its tooltip and its command', () => {
    const { say, closeItem, closeCalls, bar } = rig();
    say('load-error', 's1', 'developer', 'Cursor is not logged in');
    assert.strictEqual(closeCalls.at(-1), 'show');
    assert.strictEqual(closeItem.text, '$(close)');
    assert.strictEqual(closeItem.tooltip, 'Close this notice');
    assert.strictEqual(closeItem.command, 'jawataChat.closeStatusNotice');
    bar.dispose();
  });

  test('a notice that arrives after a running card of its seat stays', () => {
    const { say, item, bar, hire } = rig();
    hire('R', 'developer', 'running');
    say('load-error', 's1', 'developer', 'Cursor is not logged in');
    assert.ok(item.text.startsWith('$(error)'), `the notice was taken away: ${item.text}`);
    bar.dispose();
  });
});
