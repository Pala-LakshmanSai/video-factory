// Cause lines of failed pod runs (agent.ts /error, mcp.ts wait_job). Kept apart from agent.ts so mcp.ts can use them
// without importing the agent routes.

/** The line that names the cause in a failed run's log tail: the last error-looking line that is not a stack frame or
 *  progress output. Failure messages lead with it, so a job that died deep in a stack trace still says why
 *  ("FrameReader: no frames decoded", "bash: sheets.sh: No such file or directory"). "" when none. */
export function errorLine(tail: string): string {
	const lines = String(tail ?? "").split("\n").map((l) => l.trim()).filter(Boolean)
		.filter((l) => !/^at\s|^VF_PROGRESS|^\[\d+-\d+\]|^\.\.\.|^Node\.js v|^--- last stderr lines ---$/.test(l));
	for (let i = lines.length - 1; i >= 0; i--)
		if (/error|exception|failed|fatal|no such file|not found|cannot|killed|traceback|invalid|denied|timed? ?out|exited \d|no space left|disk full/i.test(lines[i])) return lines[i].slice(0, 300);
	return "";
}

/**
 * Causes worth another try on the same pod: network and storage hiccups, lost or hung processes, out-of-memory kills,
 * and a bare "<skill> render exited N (vcpus ...)" line, which says nothing about the cause. Anything else (a missing
 * module or file, a syntax or type error, a QA gate) fails identically every time.
 */
export function repeatable(cause: string): boolean {
	return /ECONNRESET|ETIMEDOUT|EAI_AGAIN|ECONNREFUSED|EPIPE|socket hang up|fetch failed|network|download failed|timed? ?out|\b(?:429|50[0-4])\b|rate limit|killed|SIGKILL|SIGTERM|out of memory|ENOMEM|render exited -?\d+ \(vcpus|stalled|hung|heartbeat/i.test(cause);
}

/** A failed job's log tail for wait_job: the cause line first, then the last `n` characters of the tail. */
export function errorTail(tail: string, n = 1500): string {
	const t = String(tail ?? "");
	const cause = errorLine(t), end = t.slice(-n);
	return cause && !end.startsWith(cause) ? `${cause}\n...\n${end}` : end;
}
