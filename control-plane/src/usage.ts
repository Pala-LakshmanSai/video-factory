// VA controls (owner, 2026-12-05): keys never reach read-only (VA) machines, but VAs still make images through the
// factory, which logs every call; the owner sees per person what they made (GET /sync/usage, `vf usage`).
const bad = (msg: string, status = 400) => Response.json({ error: msg }, { status });

/** Files that hold a paid API key: never listed or served to a read-only key, never packed with other files. */
export const secretFile = (root: string, path: string) => root === "vf-secrets" || /(^|\/)secrets\/[^/]+\.key$/.test(path);

const KIE_PATH = /^api\/v1\/[A-Za-z0-9/_-]{1,120}$/;

/** /sync/kie/api/v1/... -> https://api.kie.ai/api/v1/... with the factory's key; POSTs (paid tasks) are logged. */
export async function kieProxy(req: Request, e: Env, by: string, rest: string): Promise<Response> {
	const key = (e as unknown as Record<string, string | undefined>).KIE_API_KEY;
	if (!key) return bad("the factory's Kie key is not set (owner: wrangler secret put KIE_API_KEY)", 503);
	if (!KIE_PATH.test(rest) || (req.method !== "GET" && req.method !== "POST")) return bad("not a Kie API path", 404);
	const body = req.method === "POST" ? await req.text() : undefined;
	const r = await fetch(`https://api.kie.ai/${rest}${new URL(req.url).search}`, { method: req.method, headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" }, body });
	const text = await r.text();
	if (body !== undefined) {
		const j = (s: string) => {
			try {
				return JSON.parse(s) as Record<string, any>;
			} catch {
				return {};
			}
		};
		const b = j(body);
		const prompt = String(b.input?.prompt ?? b.prompt ?? "").slice(0, 500) || null;
		await e.DB.prepare("INSERT INTO kie_calls (at, by, path, model, task_id, project, prompt, status) VALUES (?, ?, ?, ?, ?, ?, ?, ?)")
			.bind(Date.now(), by, rest, String(b.model ?? "").slice(0, 80) || null, String(j(text).data?.taskId ?? "").slice(0, 80) || null, (req.headers.get("X-VF-Project") ?? "").slice(0, 200) || null, prompt, r.status)
			.run();
	}
	return new Response(text, { status: r.status, headers: { "Content-Type": r.headers.get("Content-Type") ?? "application/json" } });
}

/** Owner report: every job (who, when, title, brief, style, state, cost) and Kie use per person and project. */
export async function usage(db: D1Database, days: number, by?: string | null) {
	const since = Date.now() - Math.max(1, Math.min(365, days || 30)) * 86400_000;
	const jobs = await db
		.prepare("SELECT id, created_at, created_by, title, brief, style, state, cost_usd FROM jobs WHERE created_at > ? ORDER BY created_at DESC LIMIT 2000")
		.bind(since)
		.all();
	const kie = await db
		.prepare("SELECT by, project, model, COUNT(*) AS calls, MIN(at) AS first_at, MAX(at) AS last_at FROM kie_calls WHERE at > ? GROUP BY by, project, model ORDER BY last_at DESC LIMIT 2000")
		.bind(since)
		.all();
	// one person's calls in full (time, model, project, prompt): what exactly they generated
	const calls = by
		? (await db.prepare("SELECT at, path, model, project, prompt, status FROM kie_calls WHERE by = ? AND at > ? ORDER BY at DESC LIMIT 2000").bind(by, since).all()).results
		: undefined;
	return { since, jobs: jobs.results, kie: kie.results, ...(calls ? { calls } : {}) };
}
