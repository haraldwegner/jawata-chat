// Sprint 28l S7r step 7: the screens port the studio's page was built against (P, the studio's vendored copy of
// @jawata/screens-port) must still be answered by this checkout's port (C). Every call and event of P must be in C with
// the same kind and owner, and every method of P's ScreensPort must be declared the same way in C; additions pass,
// because a call the page never makes cannot break it.
// Usage: node scripts/port-compat.mjs <P: folder of a built screens-port> <C: folder of a built screens-port>
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

/**
 * The methods of the ScreensPort interface of a port.d.ts, each name mapped to its declaration with the spaces folded.
 * @param text the text of a port.d.ts
 * @returns name to declaration
 */
export function portMethods(text) {
  const start = text.indexOf('export interface ScreensPort {');
  if (start < 0) throw new Error('no interface ScreensPort in the declaration file');
  const body = text.slice(start, text.indexOf('\n}', start));
  const methods = new Map();
  for (const raw of body.replace(/\/\*\*[\s\S]*?\*\//g, '').split('\n').slice(1)) {
    const line = raw.trim().replace(/\s+/g, ' ');
    const name = /^([A-Za-z_$][\w$]*)\s*\(/.exec(line);
    if (name) methods.set(name[1], line);
  }
  return methods;
}

/**
 * What of the port P the port C does not answer as P declares it.
 * @param p `{ calls, events, methods }` of the port the page was built against
 * @param c `{ calls, events, methods }` of this checkout's port
 * @returns one sentence per difference; empty when C answers everything P has
 */
export function portProblems(p, c) {
  const problems = [];
  for (const [name, row] of Object.entries(p.calls)) {
    const now = c.calls[name];
    if (!now) problems.push(`the call ${name} of the page's port is missing`);
    else if (now.kind !== row.kind || now.owner !== row.owner) problems.push(`the call ${name} changed from ${row.kind}/${row.owner} to ${now.kind}/${now.owner}`);
  }
  for (const [name, row] of Object.entries(p.events)) {
    const now = c.events[name];
    if (!now) problems.push(`the event ${name} of the page's port is missing`);
    else if (now.owner !== row.owner) problems.push(`the event ${name} changed owner from ${row.owner} to ${now.owner}`);
  }
  for (const [name, declared] of p.methods) {
    const now = c.methods.get(name);
    if (now === undefined) problems.push(`the method ${name} of the page's ScreensPort is missing`);
    else if (now !== declared) problems.push(`the method ${name} is declared \`${now}\`, the page was built against \`${declared}\``);
  }
  return problems;
}

/**
 * Reads a built screens-port folder.
 * @param dir a folder holding port.js and port.d.ts
 * @returns its calls, events and methods
 */
export async function readPort(dir) {
  const mod = await import(pathToFileURL(join(dir, 'port.js')).href);
  return { calls: mod.PORT_CALLS, events: mod.PORT_EVENTS, methods: portMethods(readFileSync(join(dir, 'port.d.ts'), 'utf8')) };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [pDir, cDir] = process.argv.slice(2);
  if (!pDir || !cDir) { console.error('usage: node scripts/port-compat.mjs <page port dist> <this port dist>'); process.exit(2); }
  const problems = portProblems(await readPort(pDir), await readPort(cDir));
  if (problems.length > 0) {
    console.error(`port-compat: this checkout's port does not answer the port the studio page was built against:\n  ${problems.join('\n  ')}`);
    process.exit(1);
  }
  console.log('port-compat: this checkout answers every call, event and method of the page\'s port');
}
