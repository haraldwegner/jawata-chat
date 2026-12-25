// Stand-ins for the screens row: a studio door and a screens engine on loopback, speaking the wires the extension's clients speak
// (screensManagerClient.ts and screensEngineClient.ts). A stand-in for the proof only; it is never shipped, and nothing under
// packages/vscode/src imports it.
import http from 'node:http';

/** Reads a request body as text. */
function readBody(req) {
  return new Promise((resolve, reject) => {
    let text = '';
    req.setEncoding('utf8');
    req.on('data', (chunk) => { text += chunk; });
    req.on('end', () => resolve(text));
    req.on('error', reject);
  });
}

/** True when the request carries `Authorization: Bearer <key>`. */
function keyed(req, key) {
  return req.headers.authorization === `Bearer ${key}`;
}

/** Listens on 127.0.0.1 at a free port and answers the url and a close that drops every open connection. */
function listen(handler) {
  return new Promise((resolve, reject) => {
    const server = http.createServer(handler);
    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      resolve({
        url: `http://127.0.0.1:${port}`,
        close: () => new Promise((done) => {
          server.close(() => done());
          server.closeAllConnections();
        }),
      });
    });
  });
}

/**
 * Starts a stand-in studio door: POST /call/<name> answers 200 with {ok: value} for a name the answers map holds, and with
 * {err: text naming the call} for any other name; it checks `Authorization: Bearer <key>` and answers 401 without it. With refuse
 * true it answers 401 to every request, also with the right key. GET /events is an open stream that sends no events.
 * @param options.key the key the door checks in the Bearer header
 * @param options.answers a map from a call name to the value that call answers
 * @param options.refuse true to refuse every request with 401
 * @returns a promise of the door's base url and a close function that drops its connections
 */
export function startDoor({ key, answers, refuse = false }) {
  return listen(async (req, res) => {
    if (refuse || !keyed(req, key)) {
      res.writeHead(401, { 'content-type': 'text/plain' });
      res.end('refused');
      return;
    }
    if (req.method === 'GET' && req.url === '/events') {
      res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache' });
      res.write(': keep-alive\n\n');
      return;
    }
    const match = /^\/call\/([^/?]+)/.exec(req.url ?? '');
    if (req.method === 'POST' && match !== null) {
      const name = decodeURIComponent(match[1]);
      await readBody(req);
      res.writeHead(200, { 'content-type': 'application/json' });
      if (Object.prototype.hasOwnProperty.call(answers, name)) {
        res.end(JSON.stringify({ ok: answers[name] }));
      } else {
        res.end(JSON.stringify({ err: `the stand-in door has no answer for ${name}` }));
      }
      return;
    }
    res.writeHead(404);
    res.end();
  });
}

/**
 * Starts a stand-in screens engine: POST /screens?conn=<id> takes a JSON-RPC request, checks the Bearer key (401 without it), answers
 * 202, and then sends the answer as a `data:` frame with the request's id on every open GET /screens/events?conn=<id> stream. The
 * answer is answers[method]; a method the answers map does not hold answers a JSON-RPC error.
 * @param options.key the key the engine checks in the Bearer header
 * @param options.answers a map from a method name to the result that method answers
 * @returns a promise of the engine's base url and a close function that drops its connections
 */
export function startEngine({ key, answers }) {
  const streams = new Map();
  return listen(async (req, res) => {
    if (!keyed(req, key)) {
      res.writeHead(401, { 'content-type': 'text/plain' });
      res.end('refused');
      return;
    }
    const url = new URL(req.url ?? '/', 'http://127.0.0.1');
    const conn = url.searchParams.get('conn') ?? '';
    if (req.method === 'GET' && url.pathname === '/screens/events') {
      res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache' });
      res.write(': keep-alive\n\n');
      const open = streams.get(conn) ?? new Set();
      open.add(res);
      streams.set(conn, open);
      req.on('close', () => open.delete(res));
      return;
    }
    if (req.method === 'POST' && url.pathname === '/screens') {
      const text = await readBody(req);
      let rpc;
      try {
        rpc = JSON.parse(text);
      } catch {
        res.writeHead(400);
        res.end();
        return;
      }
      res.writeHead(202);
      res.end();
      const reply = Object.prototype.hasOwnProperty.call(answers, rpc.method)
        ? { jsonrpc: '2.0', id: rpc.id, result: answers[rpc.method] }
        : { jsonrpc: '2.0', id: rpc.id, error: { code: -32601, message: `the stand-in engine has no answer for ${rpc.method}` } };
      for (const open of streams.get(conn) ?? []) {
        open.write(`data: ${JSON.stringify(reply)}\n\n`);
      }
      return;
    }
    res.writeHead(404);
    res.end();
  });
}
