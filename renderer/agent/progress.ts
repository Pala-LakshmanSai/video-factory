// Progress convention for bundle commands (skill render.js, vf stage commands), docs/KIT_WORKFLOW.md "Progress":
// the command prints lines `VF_PROGRESS <done> <total>` (any unit: chunks, frames, files) on stdout or stderr. The pod
// agent turns the latest into the heartbeat's pct and an ETA (seconds left at the rate so far), so a skill render no
// longer shows 0 % for its whole run. Commands that print nothing keep pct 0 as before.

export const PROGRESS_RE = /^VF_PROGRESS\s+(\d+(?:\.\d+)?)\s+(\d+(?:\.\d+)?)\s*$/;

/** Parse one output line; null when it is not a progress line (or is nonsense). */
export function parseProgress(line: string): { done: number; total: number } | null {
	const m = PROGRESS_RE.exec(line.trim());
	if (!m) return null;
	const done = Number(m[1]), total = Number(m[2]);
	return total > 0 && done >= 0 ? { done: Math.min(done, total), total } : null;
}

/** pct and ETA from successive (done, total) readings. The rate counts only from the first reading (setup, cached
 *  chunks reported at once and downloads are not work done at the render's pace). */
export class Progress {
	private first: { t: number; done: number } | null = null;
	pct = 0;
	eta_s: number | undefined;
	private now: () => number;
	constructor(now: () => number = () => performance.now()) {
		this.now = now;
	}
	update(done: number, total: number) {
		const t = this.now();
		if (!this.first || done < this.first.done) this.first = { t, done };
		this.pct = Math.round((done / total) * 1000) / 10;
		const did = done - this.first.done, el = (t - this.first.t) / 1000;
		this.eta_s = did > 0 && el > 0 ? Math.round((el / did) * (total - done)) : undefined;
		if (done >= total) this.eta_s = 0;
	}
}

/** Splits a byte stream into lines (a progress line may arrive in two pieces). */
export class LineSplitter {
	private rest = "";
	private onLine: (l: string) => void;
	constructor(onLine: (l: string) => void) {
		this.onLine = onLine;
	}
	push(d: Buffer | string) {
		const s = this.rest + d;
		const lines = s.split("\n");
		this.rest = lines.pop() ?? "";
		for (const l of lines) this.onLine(l.replace(/\r$/, ""));
		if (this.rest.length > 65536) this.rest = this.rest.slice(-65536);
	}
	flush() {
		if (this.rest) this.onLine(this.rest);
		this.rest = "";
	}
}
