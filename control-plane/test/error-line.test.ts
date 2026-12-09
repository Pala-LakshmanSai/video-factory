// Failure messages lead with the cause line, not the end of a stack trace (39 render_errors on 2026-12-06..08 showed
// only "at async footageRender (...)" frames; the real error sat higher in the log tail).
import { describe, expect, it } from "vitest";
import { errorLine } from "../src/agent";

describe("errorLine", () => {
	it("finds the cause above stack frames and progress lines", () => {
		const tail = [
			"chunk failed at 9300, retrying once",
			"VF_PROGRESS 47379 47880",
			"Error: FrameReader: no frames decoded",
			"    at FrameReader.next (/tmp/vf/footage/job/engine/lib/media.js:41:27)",
			"    at async chunk (/tmp/vf/footage/job/engine/render.js:56:21)",
			"    at async footageRender (file:///app/renderer/agent/main.ts:232:11)",
		].join("\n");
		expect(errorLine(tail)).toBe("Error: FrameReader: no frames decoded");
	});
	it("names a missing script and a Python traceback's last line", () => {
		expect(errorLine("washington-minutes stage exited 127\nbash: fix.sh: No such file or directory")).toBe("bash: fix.sh: No such file or directory");
		expect(errorLine('Traceback (most recent call last):\n  File "ab.py", line 10\nTypeError: \'NoneType\' object is not subscriptable')).toMatch(/^TypeError/);
	});
	it("returns empty when nothing looks like an error", () => {
		expect(errorLine("VF_PROGRESS 1 2\n[0-300] 0\nall good")).toBe("");
	});
});
