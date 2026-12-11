// A file attached to a prompt goes to the agent as a file:// link. The link must name the file exactly:
// '#', '?', '%', spaces and non-ASCII characters are escaped, the separators stay, a Windows drive keeps its colon.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { AgentSideConnection, ndJsonStream } from '@agentclientprotocol/sdk';
import { chatWith } from '../dist/test-support.js';

/** An agent that records the blocks of each prompt and answers the turn at once. */
function recordingAgent() {
  const blocks = [];
  const run = (input, output) => {
    new AgentSideConnection(() => ({
      async initialize() { return { protocolVersion: 1, agentCapabilities: {}, agentInfo: { name: 'rec', version: '1' } }; },
      async newSession() { return { sessionId: 's1' }; },
      async prompt({ prompt }) { blocks.push(prompt); return { stopReason: 'end_turn' }; },
    }), ndJsonStream(output, input));
  };
  return { run, blocks };
}

/** The resource links one attached file produces when sent as the only file of a prompt. */
async function linkFor(path) {
  const agent = recordingAgent();
  const c = chatWith(agent.run);
  try {
    await c.sessions.connectToAgent('agent');
    await c.port.deliver({ type: 'sendPrompt', text: 'look', files: [path] });
    const links = agent.blocks[0].filter(b => b.type === 'resource_link');
    assert.equal(links.length, 1, `one link for ${path}`);
    return links[0];
  } finally { c.dispose(); }
}

test('a path with # and ? is sent as a link with both escaped, and its name is the plain file name', async () => {
  const link = await linkFor('/home/a/b#c?d.ts');
  assert.equal(link.uri, 'file:///home/a/b%23c%3Fd.ts');
  assert.equal(link.name, 'b#c?d.ts');
});

test('a path with a space and a % is sent with %20 and %25', async () => {
  const link = await linkFor('/home/a/my 100%.ts');
  assert.equal(link.uri, 'file:///home/a/my%20100%25.ts');
});

test('a Windows drive path keeps its colon and gets forward slashes, with the space escaped', async () => {
  const link = await linkFor('C:\\x\\y z.ts');
  assert.equal(link.uri, 'file:///C:/x/y%20z.ts');
});

test('a plain path gives the same link it gave before', async () => {
  const link = await linkFor('/home/a/b.ts');
  assert.equal(link.uri, 'file:///home/a/b.ts');
  assert.equal(link.name, 'b.ts');
});
