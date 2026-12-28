/**
 * The arithmetic of a Chrome CPU profile (Sprint 28i Stage R1.2, the window test): a table of the functions that block the
 * page, the busy and idle time, the longest block, and the verdict on the chat page's block. No import of 'vscode': a plain
 * test compiles it alone.
 */

/** One node of a .cpuprofile: its call frame and its children's ids. */
export interface CpuNode {
	id: number;
	callFrame: { functionName: string; url: string; lineNumber: number; columnNumber?: number };
	children?: number[];
}

/** A Chrome .cpuprofile as Profiler.stop returns it: the nodes, the sampled leaf node ids, and the time deltas in microseconds. */
export interface CpuProfile {
	nodes: CpuNode[];
	startTime: number;
	endTime: number;
	samples: number[];
	timeDeltas: number[];
}

/** One function of the table: its name, its url, its line (the call frame's line plus one), its self time and its longest block, in ms. */
export interface FunctionRow {
	name: string;
	url: string;
	line: number;
	selfMs: number;
	longestBlockMs: number;
}

/** The summary of a profile: total, busy and idle time, the longest block and the time before it (all ms, one decimal), and the rows. */
export interface ProfileSummary {
	totalMs: number;
	busyMs: number;
	idleMs: number;
	longestBlockMs: number;
	longestBlockAtMs: number;
	rows: FunctionRow[];
}

/** A process the window test saw: its id, or null when unknown, and its type, such as renderer. */
export interface ProcessSeen {
	id: number | null;
	type: string | null;
}

/** One probe of the window test: the chat page's block, the gaps the workbench page showed without and with the block, and the processes. */
export interface BlockProbe {
	probeBlockMs: number;
	baselineGapMs: number;
	workbenchGapMs: number;
	chatProcess: ProcessSeen;
	workbenchProcess: ProcessSeen;
}

/** One decimal place: the figures are shown to one decimal, so every figure is rounded to it. */
function round1(value: number): number {
	return Math.round(value * 10) / 10;
}

/** The duration of each sample in ms: the next time delta, the last sample its own. */
function durationsMs(profile: CpuProfile): number[] {
	const n = profile.samples.length;
	return profile.samples.map((_, i) => {
		const delta = i + 1 < n ? profile.timeDeltas[i + 1] : profile.timeDeltas[n - 1];
		return delta / 1000;
	});
}

/** The name a row shows for a node: its function name, or (anonymous) when empty. */
function nameOf(node: CpuNode): string {
	return node.callFrame.functionName === '' ? '(anonymous)' : node.callFrame.functionName;
}

/**
 * Summarise a profile: each function's self time (the samples whose leaf it is) and its longest block (the longest run of
 * consecutive non-idle samples in which it is anywhere on the stack, broken by an idle sample), the busy and idle totals, and
 * the longest non-idle run of samples with the time before it. The rows hold the functions that are a leaf, sorted by self
 * time descending then by name, cut to top; the idle and root nodes are never rows.
 */
export function summarizeProfile(profile: CpuProfile, top = 15): ProfileSummary {
	const byId = new Map<number, CpuNode>();
	for (const node of profile.nodes) {
		byId.set(node.id, node);
	}
	const parent = new Map<number, number>();
	for (const node of profile.nodes) {
		for (const child of node.children ?? []) {
			parent.set(child, node.id);
		}
	}
	const durations = durationsMs(profile);
	const leaves = profile.samples.map(id => byId.get(id) as CpuNode);
	const idle = leaves.map(node => node.callFrame.functionName === '(idle)');
	// A function's key (name, url, line).
	const keyOf = (node: CpuNode) => `${nameOf(node)}\u0000${node.callFrame.url}\u0000${node.callFrame.lineNumber}`;
	const keyById = new Map<number, string>();
	const keyOfId = (id: number): string => {
		let key = keyById.get(id);
		if (key === undefined) {
			key = keyOf(byId.get(id) as CpuNode);
			keyById.set(id, key);
		}
		return key;
	};
	// The keys on a node's stack (the node and its ancestors), built once per node because a profile has far more samples than nodes.
	const stackById = new Map<number, Set<string>>();
	const stackOfNode = (id: number): Set<string> => {
		const known = stackById.get(id);
		if (known) {
			return known;
		}
		const above = parent.get(id);
		const keys = above === undefined ? new Set<string>() : new Set(stackOfNode(above));
		const node = byId.get(id);
		if (node) {
			keys.add(keyOf(node));
		}
		stackById.set(id, keys);
		return keys;
	};

	let totalMs = 0;
	let idleMs = 0;
	for (let i = 0; i < durations.length; i++) {
		totalMs += durations[i];
		if (idle[i]) {
			idleMs += durations[i];
		}
	}

	// The longest run of non-idle samples and the time before it.
	let longestBlockMs = 0;
	let longestBlockAtMs = 0;
	let runMs = 0;
	let runStartMs = 0;
	let elapsedMs = 0;
	for (let i = 0; i < durations.length; i++) {
		if (idle[i]) {
			runMs = 0;
			elapsedMs += durations[i];
			runStartMs = elapsedMs;
			continue;
		}
		if (runMs === 0) {
			runStartMs = elapsedMs;
		}
		runMs += durations[i];
		elapsedMs += durations[i];
		if (runMs > longestBlockMs) {
			longestBlockMs = runMs;
			longestBlockAtMs = runStartMs;
		}
	}

	// One row per leaf function, excluding idle and root.
	const rowsByKey = new Map<string, FunctionRow>();
	const selfByKey = new Map<string, number>();
	leaves.forEach((node, i) => {
		const name = nameOf(node);
		if (name === '(idle)' || name === '(root)') {
			return;
		}
		const key = keyOfId(profile.samples[i]);
		if (!rowsByKey.has(key)) {
			rowsByKey.set(key, {
				name,
				url: node.callFrame.url,
				line: node.callFrame.lineNumber + 1,
				selfMs: 0,
				longestBlockMs: 0,
			});
		}
		selfByKey.set(key, (selfByKey.get(key) ?? 0) + durations[i]);
	});
	for (const [key, row] of rowsByKey) {
		row.selfMs = selfByKey.get(key) ?? 0;
	}
	const ranked = [...rowsByKey.entries()]
		.sort(([, a], [, b]) => b.selfMs - a.selfMs || (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))
		.slice(0, top);
	// The longest run only for the rows shown: consecutive non-idle samples with this function on the stack.
	for (const [key, row] of ranked) {
		let run = 0;
		let best = 0;
		for (let i = 0; i < durations.length; i++) {
			if (idle[i] || !stackOfNode(profile.samples[i]).has(key)) {
				run = 0;
				continue;
			}
			run += durations[i];
			best = Math.max(best, run);
		}
		row.longestBlockMs = best;
	}
	const rows = ranked
		.map(([, row]) => ({ ...row, selfMs: round1(row.selfMs), longestBlockMs: round1(row.longestBlockMs) }));

	return {
		totalMs: round1(totalMs),
		busyMs: round1(totalMs - idleMs),
		idleMs: round1(idleMs),
		longestBlockMs: round1(longestBlockMs),
		longestBlockAtMs: round1(longestBlockAtMs),
		rows,
	};
}

/**
 * The Markdown table of a summary: a title line, the busy and longest-block line, an empty line, the header, the separator,
 * then one line per row. A pipe in a name is escaped; the url and line are left out when the url is empty.
 */
export function renderTable(title: string, summary: ProfileSummary): string {
	const fmt = (value: number) => value.toFixed(1);
	const lines = [
		`#### ${title}`,
		`busy ${fmt(summary.busyMs)} ms of ${fmt(summary.totalMs)} ms; longest block ${fmt(summary.longestBlockMs)} ms at ${fmt(summary.longestBlockAtMs)} ms`,
		'',
		'| function | self ms | longest block ms |',
		'|---|---:|---:|',
	];
	for (const row of summary.rows) {
		const name = row.name.replace(/\|/g, '\\|');
		const where = row.url === '' ? '' : ` (${row.url}:${row.line})`;
		lines.push(`| ${name}${where} | ${fmt(row.selfMs)} | ${fmt(row.longestBlockMs)} |`);
	}
	return lines.join('\n');
}

/** The number of cpus in a Linux cpu list such as 0-3,8,10-11: each range counts its members, each single cpu one; '' is 0. */
export function cpusInList(list: string): number {
	const text = list.trim();
	if (text === '') {
		return 0;
	}
	let count = 0;
	for (const part of text.split(',')) {
		const [first, last] = part.trim().split('-');
		count += last === undefined ? 1 : Number(last) - Number(first) + 1;
	}
	return count;
}

/** A process as the verdict writes it: its type and id, or unknown when the id is null. */
function processText(process: ProcessSeen): string {
	return process.id === null ? 'unknown' : `${process.type} ${process.id}`;
}

/**
 * The verdict line of one probe: the stall is the workbench's gap less the baseline gap, whole ms and not below 0; the verdict
 * is blocks-window when the stall is at least half the probe's block, chat-only otherwise. Both processes are named.
 */
export function verdictLine(probe: BlockProbe): string {
	const stall = Math.round(Math.max(0, probe.workbenchGapMs - probe.baselineGapMs));
	const chat = processText(probe.chatProcess);
	const workbench = processText(probe.workbenchProcess);
	if (stall >= 0.5 * probe.probeBlockMs) {
		return `VERDICT blocks-window: a ${probe.probeBlockMs} ms block of the chat page stalled the VS Code workbench page by ${stall} ms; chat page process: ${chat}; workbench process: ${workbench}.`;
	}
	return `VERDICT chat-only: a ${probe.probeBlockMs} ms block of the chat page stalled the VS Code workbench page by ${stall} ms (under half of the block); chat page process: ${chat}; workbench process: ${workbench}.`;
}
