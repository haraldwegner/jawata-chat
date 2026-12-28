/**
 * The arithmetic of the keystroke-lag measurement (Sprint 28i Stage 3.7r): summaries of a measured list, the outcome of each
 * blank-ending keystroke's phrase, and the verdict against the limit. No import of 'vscode': a plain test compiles it alone.
 */

/** One measured list: how many values there were, the median, the 95th percentile (nearest rank) and the largest, to one decimal. */
export interface Summary {
	count: number;
	median: number | null;
	slowest5: number | null;
	max: number | null;
}

/** One keystroke the page recorded: its index, its keydown time in ms, the field's text after it, and whether it was a blank that asked for a phrase. */
export interface Keystroke {
	index: number;
	downAt: number;
	endsWord: boolean;
	textAfter: string;
}

/** One phrase the page drew: the field's text when it was drawn, the phrase, and the time it was fully drawn in ms. */
export interface Shown {
	text: string;
	phrase: string;
	at: number;
}

/** What became of one blank-ending keystroke's phrase: drawn in time, drawn late, or not drawn for that text. */
export interface Outcome {
	index: number;
	outcome: 'drawn-in-time' | 'drawn-late' | 'none';
	delayMs: number | null;
}

/** Summarise a list of measured values. */
export function summarize(values: number[]): Summary {
	if (values.length === 0) {
		return { count: 0, median: null, slowest5: null, max: null };
	}
	const sorted = [...values].sort((a, b) => a - b);
	const n = sorted.length;
	const middle = n >> 1;
	const median = n % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
	// Nearest rank: the smallest value with at least 95 percent of the values at or below it.
	const slowest5 = sorted[Math.ceil((n * 95) / 100) - 1];
	return { count: n, median: round1(median), slowest5: round1(slowest5), max: round1(sorted[n - 1]) };
}

/** One decimal place: the figures are shown to one decimal, so the summary is rounded to it. */
function round1(value: number): number {
	return Math.round(value * 10) / 10;
}

/**
 * The JVM heap argument for the resident engine of the window test. An unset or empty value gives the default -Xmx768m; a whole
 * number from 1 with m or g (either case), such as 3g or 768m, gives -Xmx<value>; anything else throws, naming the raw value.
 */
export function engineHeapArgument(raw: string | undefined): string {
	if (raw === undefined || raw === '') {
		return '-Xmx768m';
	}
	if (/^[1-9][0-9]*[mgMG]$/.test(raw)) {
		return `-Xmx${raw}`;
	}
	throw new Error(`JAWATA_Z16_ENGINE_HEAP must be a number and m or g, such as 768m or 3g, got '${raw}'`);
}

/** The outcome of every blank-ending keystroke, in typing order. */
export function phraseOutcomes(keys: Keystroke[], shown: Shown[], limitMs: number): Outcome[] {
	const outcomes: Outcome[] = [];
	keys.forEach((key, position) => {
		if (!key.endsWord) {
			return;
		}
		const nextDown = position + 1 < keys.length ? keys[position + 1].downAt : Number.POSITIVE_INFINITY;
		// The earliest phrase drawn after this blank for the text the field held right after it.
		const drawn = shown
			.filter(entry => entry.text === key.textAfter && entry.at >= key.downAt)
			.sort((a, b) => a.at - b.at)[0];
		if (!drawn) {
			outcomes.push({ index: key.index, outcome: 'none', delayMs: null });
			return;
		}
		const delayMs = drawn.at - key.downAt;
		const inTime = drawn.at < nextDown && delayMs <= limitMs;
		outcomes.push({ index: key.index, outcome: inTime ? 'drawn-in-time' : 'drawn-late', delayMs });
	});
	return outcomes;
}

/** Whether the slowest 5 percent of a summary is within the limit, or there is no figure to judge. */
export function verdict(summary: Summary, limitMs: number): 'within' | 'over' | 'no-figure' {
	if (summary.count === 0 || summary.slowest5 === null) {
		return 'no-figure';
	}
	return summary.slowest5 <= limitMs ? 'within' : 'over';
}

/**
 * The text the window test types: with the slash on, a leading `/` so the chat asks the engine for nothing (the baseline of the
 * lag figures); a text that already starts with `/` is typed unchanged, and with the slash off the text is typed unchanged.
 */
export function typedText(text: string, slash: boolean): string {
	if (!slash || text.startsWith('/')) {
		return text;
	}
	return `/${text}`;
}

/**
 * Whether the window test accepts a run label: model-on and model-off always; model-asked-nothing (the slash baseline) only
 * with the slash on; every other label, the empty one included, is refused.
 */
export function labelAllowed(label: string, slash: boolean): boolean {
	if (label === 'model-on' || label === 'model-off') {
		return true;
	}
	return label === 'model-asked-nothing' && slash;
}
