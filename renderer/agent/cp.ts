// Control-plane client: SPEC §5 Agent API with Bearer JOB_TOKEN.
import type {
	BundleOut, Cmd, DoneIn, NextTaskOut, PreviewVideoIn, StageOutputOut, StageResultIn, ErrorIn, ErrorOut, HeartbeatIn, HelloIn, HelloOut, SpecOut, UploadSessionIn, UploadSessionOut,
} from "../../packages/contract/src/index.ts";

export class Gone extends Error {} // job terminal or token rejected: stop and self-destruct
export class Held extends Error {} // control plane answered but deliberately held us (X-VF-Hold): reachable, retry

export const PREVIEW_CHUNK = 60;
export const PREVIEW_TRIES = 4;
export let PREVIEW_BACKOFF_MS = 2000; // 2, 4, 8 s
export const setPreviewBackoff = (ms: number) => void (PREVIEW_BACKOFF_MS = ms); // tests

export class ControlPlane {
	base: string;
	token: string;
	constructor(base: string, jobId: string, token: string) {
		this.base = `${base.replace(/\/$/, "")}/agent/${encodeURIComponent(jobId)}`;
		this.token = token;
	}

	async req(path: string, init: RequestInit = {}, timeoutMs = 70_000): Promise<Response> {
		const res = await fetch(this.base + path, {
			...init,
			signal: AbortSignal.timeout(timeoutMs),
			headers: { Authorization: `Bearer ${this.token}`, ...(init.body && typeof init.body === "string" ? { "Content-Type": "application/json" } : {}), ...init.headers },
		});
		if (res.status === 401 || res.status === 410) throw new Gone(`${path}: ${res.status} ${await res.text().catch(() => "")}`);
		return res;
	}
	async post<T>(path: string, body: unknown): Promise<T> {
		const res = await this.req(path, { method: "POST", body: JSON.stringify(body) });
		if (!res.ok) {
			const msg = `${path}: ${res.status} ${(await res.text().catch(() => "")).slice(0, 300)}`;
			throw res.headers.get("X-VF-Hold") ? new Held(msg) : new Error(msg);
		}
		return (await res.json()) as T;
	}

	hello = (b: HelloIn) => this.post<HelloOut>("/hello", b);
	heartbeat = (b: HeartbeatIn) => this.post<{ cmd: Cmd | `fault:${string}` }>("/heartbeat", b);
	error = (b: ErrorIn) => this.post<ErrorOut>("/error", b);
	uploadSession = (b: UploadSessionIn) => this.post<UploadSessionOut>("/upload-session", b);
	/**
	 * /done verifies on Drive and retires the pod server-side, which can outlast the default timeout. It is
	 * idempotent there, so a network error, timeout or 5xx is retried instead of surfacing as a render failure
	 * (which would re-render). A 410 after a retry means our earlier /done (or a failure path) finished the job;
	 * 409 (another file holds the claim) is not a render failure either.
	 * ponytail: retries until the pod TTL self-destructs it; add a cap if a stuck control plane must fail sooner.
	 */
	async done(b: DoneIn, pauseMs = 10_000): Promise<void> {
		for (let i = 0; ; i++) {
			if (i) await new Promise((r) => setTimeout(r, pauseMs));
			let res: Response;
			try {
				res = await this.req("/done", { method: "POST", body: JSON.stringify(b) }, 300_000);
			} catch (e) {
				if (e instanceof Gone && i > 0) return;
				if (e instanceof Gone) throw e;
				console.log(`/done attempt ${i + 1} failed, retrying:`, (e as Error).message);
				continue;
			}
			if (res.ok) return;
			// Status decides; the body is diagnostics only and may itself fail to read.
			const msg = `/done: ${res.status} ${(await res.text().catch(() => "")).slice(0, 300)}`;
			// 409: another file holds the verify claim; not a render failure. The control plane drives what's next.
			if (res.status === 409) return void console.log(msg);
			if (res.status < 500) throw new Error(msg);
			console.log(`${msg}; retrying`);
		}
	}
	bench = (render_s: number) => this.post<unknown>("/bench", { render_s });
	voiceover = () => this.req("/input/voiceover", {}, 600_000);
	pkg = () => this.req("/input/package", {}, 600_000); // style "custom": .tar.gz of the job's style package
	/** Style "footage": manifest + signed links (GET /input/bundle). */
	async bundle(task?: string): Promise<BundleOut> {
		const res = await this.req(`/input/bundle${task ? `?task=${encodeURIComponent(task)}` : ""}`);
		if (!res.ok) throw new Error(`/input/bundle: ${res.status} ${(await res.text().catch(() => "")).slice(0, 300)}`);
		return (await res.json()) as BundleOut;
	}

	/** Style "stage": signed PUT links for output files, then the result (job done/failed; the pod is deleted). */
	stageLinks = async (sha256s: string[]) => (await this.post<StageOutputOut>("/output", { sha256s })).links;
	/** Style "footage" with a host: record the stored style render under the bundle's style key. */
	styleCache = (key: string, sha256: string) => this.post<{ ok: boolean }>("/style-cache", { key, sha256 });
	/** Returns {warm: true} when the control plane keeps this pod for the next task (warm workbench). */
	async stageResult(b: StageResultIn): Promise<{ warm?: boolean }> {
		for (let i = 0; ; i++) {
			try {
				const res = await this.req("/result", { method: "POST", body: JSON.stringify(b) }, 300_000);
				if (res.ok) return ((await res.json().catch(() => ({}))) as { warm?: boolean }) ?? {};
				if (res.status < 500) return (console.log(`/result: ${res.status} ${(await res.text().catch(() => "")).slice(0, 300)}`), {});
			} catch (e) {
				if (e instanceof Gone) return {}; // a retry after our first /result finished the job (pod being deleted)
				if (i >= 5) throw e;
			}
			await new Promise((r) => setTimeout(r, 10_000));
		}
	}

	/** Style footage: the stored low-res preview video and its checks. An older control plane answers 404: ignored. */
	async previewVideo(b: PreviewVideoIn): Promise<boolean> {
		const res = await this.req("/preview-video", { method: "POST", body: JSON.stringify(b) });
		if (!res.ok) console.log(`/preview-video: ${res.status} ${(await res.text().catch(() => "")).slice(0, 200)}`);
		return res.ok;
	}
	/** Warm workbench: the next task (null: none yet, ask again). Throws Gone when the bench was closed. */
	async nextTask(): Promise<NextTaskOut | null> {
		const res = await this.req("/next-task", {}, 70_000);
		if (res.status === 200) return (await res.json()) as NextTaskOut;
		if (res.status === 204) return null;
		throw new Error(`/next-task: ${res.status} ${(await res.text().catch(() => "")).slice(0, 200)}`);
	}

	/** Long-poll until a plan arrives. */
	async spec(): Promise<SpecOut> {
		for (;;) {
			let res: Response;
			try {
				res = await this.req("/spec");
			} catch (e) {
				if (e instanceof Gone) throw e;
				// A network blip or timeout is not a job failure: the pod TTL bounds this loop.
				console.log("/spec failed, retrying:", (e as Error).message);
				await new Promise((r) => setTimeout(r, 5000));
				continue;
			}
			if (res.status === 200) return (await res.json()) as SpecOut;
			if (res.status !== 204) await new Promise((r) => setTimeout(r, 3000));
		}
	}

	/** Posted in chunks of PREVIEW_CHUNK frames: one request with a long video's ~800 frames exceeds Worker limits.
	 *  The control plane marks the round ready once every scene has its 3 frames, whichever request brings the last. */
	async previews(frames: Map<string, Buffer>) {
		const all = [...frames];
		for (let i = 0; i < all.length; i += PREVIEW_CHUNK) {
			// A transient failure (5xx, timeout) retries this chunk only, so a blip never costs a full preview re-render.
			for (let tries = 1; ; tries++) {
				const form = new FormData();
				for (const [name, jpeg] of all.slice(i, i + PREVIEW_CHUNK)) form.append(name, new Blob([new Uint8Array(jpeg)], { type: "image/jpeg" }), `${name}.jpg`);
				try {
					const res = await this.req("/previews", { method: "POST", body: form });
					if (res.status === 201) break;
					const err = new Error(`/previews: ${res.status} ${(await res.text().catch(() => "")).slice(0, 300)}`);
					if (res.status < 500 || tries >= PREVIEW_TRIES) throw err;
				} catch (e) {
					if (e instanceof Gone || tries >= PREVIEW_TRIES || /^\/previews: [1-4]\d\d/.test((e as Error).message)) throw e;
				}
				await new Promise((r) => setTimeout(r, PREVIEW_BACKOFF_MS * 2 ** (tries - 1)));
			}
		}
	}
}
