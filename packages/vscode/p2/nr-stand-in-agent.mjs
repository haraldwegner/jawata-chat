// The stand-in agent of the window test: an ACP agent with no model behind it, started as a child process by
// test-plain/nr-stand-in.test.mjs and spoken to over its stdin and stdout (stdout carries only the protocol).
// It serves the long conversation (S1: loadSession replays NR_TURNS turns) and the Agent Control panel with working
// hires (S2: the extension method jawata/hire/team answers NR_HIRES running rows).
// Env variables:
//   NR_SDK_URL     file URL of the @agentclientprotocol/sdk module, imported at start (required).
//   NR_TURNS       whole number of turns loadSession replays, default 0.
//   NR_HIRES       whole number of running hire rows jawata/hire/team answers, default 0.
//   NR_TEAM_MODE   'changing' (default): lastSaid, currentCall and calls change at every ask.
//                  'seconds-only': only the second and millisecond counters change at every ask.
import { Readable, Writable } from 'node:stream';

const { AgentSideConnection, RequestError, ndJsonStream } = await import(process.env.NR_SDK_URL);

const TURNS = parseInt(process.env.NR_TURNS || '0', 10);
const HIRES = parseInt(process.env.NR_HIRES || '0', 10);
const TEAM_MODE = process.env.NR_TEAM_MODE || 'changing';
const SESSION_ID = 'nr-live';
const LONG_ID = 'nr-long';

let asks = 0;
let conn;

/** The chat's answer to the team ask: NR_HIRES working rows, every number and text moved on by one ask. */
function team() {
  asks += 1;
  const n = asks;
  const changing = TEAM_MODE === 'changing';
  const running = [];
  for (let i = 0; i < HIRES; i++) {
    const calls = [];
    for (let c = 0; c < (changing ? n : 1); c++) calls.push(`call ${i}.${c}`);
    running.push({
      planId: `nr-hire-${i}`,
      name: `Hire ${i}`,
      seat: 'developer',
      task: 'nr task',
      brain: 'nr-brain',
      model: 'nr-model',
      parentPlanId: '',
      elapsedMs: 1000 * n + i,
      facts: {
        state: 'working',
        sinceSeconds: 10 + n,
        currentCall: changing ? `call now ${n}` : 'call now',
        currentCallSeconds: n,
        lastSaid: changing ? `said ${n}` : 'said',
        lastSaidSeconds: 5,
        calls,
        answers: [],
      },
    });
  }
  return { running, ended: [] };
}

/** One turn's question, a text of at least 150 characters that starts with the turn's number. */
function question(i) {
  return `Question ${i}: ${'please tell me about the chat window and its scroll position. '.repeat(3)}`;
}

/** One turn's answer, at least 500 characters, different for each turn, with a Markdown code fence. */
function answer(i) {
  return `Answer ${i}: ${`The stand-in answers turn ${i} with a fixed sentence about the window. `.repeat(8)}\n\n\`\`\`js\nconsole.log(${i});\n\`\`\``;
}

const agent = {
  async initialize() {
    return {
      protocolVersion: 1,
      agentCapabilities: { loadSession: true, sessionCapabilities: { list: {} } },
      authMethods: [],
    };
  },

  async newSession() {
    return { sessionId: SESSION_ID };
  },

  async listSessions() {
    return {
      sessions: [{
        sessionId: LONG_ID,
        cwd: '/tmp',
        title: 'A long conversation',
        updatedAt: '2026-12-01T10:00:00.000Z',
      }],
    };
  },

  async loadSession() {
    for (let i = 0; i < TURNS; i++) {
      await conn.sessionUpdate({ sessionId: LONG_ID, update: { sessionUpdate: 'user_message_chunk', content: { type: 'text', text: question(i) } } });
      await conn.sessionUpdate({ sessionId: LONG_ID, update: { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: answer(i) } } });
      if (i >= 10 && i % 10 === 0) {
        await conn.sessionUpdate({ sessionId: LONG_ID, update: { sessionUpdate: 'tool_call', toolCallId: `nr-tool-${i}`, title: 'nr tool', kind: 'other', status: 'completed' } });
      }
    }
    return {};
  },

  async prompt() {
    await conn.sessionUpdate({ sessionId: SESSION_ID, update: { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'ok' } } });
    return { stopReason: 'end_turn' };
  },

  async cancel() { /* nothing runs */ },

  async extMethod(method) {
    if (method.replace(/^_/, '') !== 'jawata/hire/team') {
      throw new RequestError(-32601, 'Method not found');
    }
    return team();
  },
};

conn = new AgentSideConnection(() => agent, ndJsonStream(Writable.toWeb(process.stdout), Readable.toWeb(process.stdin)));
