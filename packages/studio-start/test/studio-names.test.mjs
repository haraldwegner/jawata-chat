// The setting names the studio's sentences use come from a parameter (StudioNames); with none given they are the chat's.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import * as studio from '../dist/index.js';

const JAVA = { studio: 'jawataJava.studio', address: 'jawataJava.server', who: 'jawata Java' };

/** Ports whose clock only moves when the code sleeps, whose probe always answers, and that record every start. */
function ports(overrides = {}) {
  let t = 0;
  const made = {
    started: [],
    probe: async () => false,
    start: async (command, args) => { made.started.push([command, args]); },
    now: () => t,
    sleep: async (ms) => { t += ms; await new Promise(resolve => setImmediate(resolve)); },
    whileWaiting: (_text, job) => job(),
    readFile: async () => undefined,
    say: () => undefined,
    ...overrides,
  };
  return made;
}

describe('StudioNames', () => {
  it('the chat names are exported and say jawataChat.studio, jawataChat.agent and the chat', () => {
    assert.equal(studio.CHAT_NAMES.studio, 'jawataChat.studio');
    assert.equal(studio.CHAT_NAMES.address, 'jawataChat.agent');
    assert.equal(studio.CHAT_NAMES.who, 'the chat');
  });

  it('with no names given, the setting sentences say jawataChat.studio', async () => {
    const handoffDir = fs.mkdtempSync(path.join(os.tmpdir(), 'names-chat-'));
    try {
      const unset = await new studio.StudioStart(ports(), new Map()).ensure('http://127.0.0.1:9', undefined, ['/f'], {});
      assert.match(unset.why, /jawataChat\.studio is not set/);
      const empty = { command: '', args: [], handoffDir };
      const bad = await new studio.StudioStart(ports(), new Map()).ensure('http://127.0.0.1:9', empty, ['/f'], {});
      assert.match(bad.why, /jawataChat\.studio needs a command/);
    } finally {
      fs.rmSync(handoffDir, { recursive: true, force: true });
    }
  });

  it('with the java names, an ask with no studio setting says jawataJava.studio and not jawataChat', async () => {
    const unset = await new studio.StudioStart(ports(), new Map(), JAVA).ensure('http://127.0.0.1:9', undefined, ['/f'], {});
    assert.match(unset.why, /jawataJava\.studio is not set/);
    assert.doesNotMatch(unset.why, /jawataChat/);
  });

  it('with the java names, a studio setting with an empty command says jawataJava.studio needs a command', async () => {
    const handoffDir = fs.mkdtempSync(path.join(os.tmpdir(), 'names-java-'));
    try {
      const empty = { command: '', args: [], handoffDir };
      const bad = await new studio.StudioStart(ports(), new Map(), JAVA).ensure('http://127.0.0.1:9', empty, ['/f'], {});
      assert.match(bad.why, /jawataJava\.studio needs a command/);
    } finally {
      fs.rmSync(handoffDir, { recursive: true, force: true });
    }
  });

  it('with the java names, an address that is not http says JAWATA_URL in jawataJava.server, and no address says so jawata Java does not look for the studio', async () => {
    const badAddress = await new studio.StudioStart(ports(), new Map(), JAVA).ensure('ftp://x', undefined, [], {});
    assert.match(badAddress.why, /JAWATA_URL in jawataJava\.server/);
    const noAddress = await new studio.StudioStart(ports(), new Map(), JAVA).ensure(undefined, undefined, [], {});
    assert.match(noAddress.why, /so jawata Java does not look for the studio/);
  });

  it('with no names given, the same two address sentences say JAWATA_URL in jawataChat.agent and so the chat does not look for the studio', async () => {
    const badAddress = await new studio.StudioStart(ports(), new Map()).ensure('ftp://x', undefined, [], {});
    assert.match(badAddress.why, /JAWATA_URL in jawataChat\.agent/);
    const noAddress = await new studio.StudioStart(ports(), new Map()).ensure(undefined, undefined, [], {});
    assert.match(noAddress.why, /so the chat does not look for the studio/);
  });

  it('with the java names, a hand-off with an absolute handoffDir but an empty command is refused as bad-studio-setting naming jawataJava.studio', async () => {
    const handoffDir = fs.mkdtempSync(path.join(os.tmpdir(), 'names-handoff-'));
    try {
      const empty = { command: '', args: [], handoffDir };
      const refused = await new studio.StudioStart(ports(), new Map(), JAVA).ensure('http://127.0.0.1:9', empty, ['/f'], {});
      assert.equal(refused.kind, 'bad-studio-setting');
      assert.match(refused.why, /jawataJava\.studio/);
    } finally {
      fs.rmSync(handoffDir, { recursive: true, force: true });
    }
  });
});
