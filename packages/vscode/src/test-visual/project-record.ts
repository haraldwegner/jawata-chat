import * as fs from 'fs';
import * as path from 'path';

/** The project record a picture test has the Jawata Project Manager draw: the one the page's own tests draw, with sprints, stages and audits in it. */
const RECORD = path.join(__dirname, '..', '..', '..', 'project-view', 'test', 'fixtures', 'stages-28h-bugfixes.json');

/**
 * A recorded session of the engine with the project record's answer added to it, written into `folder`: the page asks the engine for
 * `_jawata/project/snapshot`, which no recording holds. The answer is there several times, once for each time the page may ask. Whoever
 * made `folder` removes it.
 */
export function sessionWithTheRecord(folder: string): string {
	const recorded = fs.readFileSync(require.resolve('@jawata/acp-contract/sessions/R1-jawata.jsonl'), 'utf8').trim().split('\n');
	const record: unknown = JSON.parse(fs.readFileSync(RECORD, 'utf8'));
	const asked = Array.from({ length: 8 }, (_, i) => [
		JSON.stringify({ dir: 'send', msg: { jsonrpc: '2.0', id: 900 + i, method: '_jawata/project/snapshot' } }),
		JSON.stringify({ dir: 'recv', msg: { jsonrpc: '2.0', id: 900 + i, result: record } }),
	]).flat();
	const file = path.join(folder, 'session.jsonl');
	fs.writeFileSync(file, `${[...recorded, ...asked].join('\n')}\n`);
	return file;
}
