// VA controls (owner, 2026-12-05): keys never reach read-only (VA) machines, but VAs still make images through the
// factory, which logs every call; the owner sees per person what they made, where, and what it cost
// (GET /sync/usage for `vf usage`, the /admin/usage dashboard from report()).
const bad = (msg: string, status = 400) => Response.json({ error: msg }, { status });

/** Files that hold a paid API key: never listed or served to a read-only key, never packed with other files. */
export const secretFile = (root: string, path: string) => root === "vf-secrets" || /(^|\/)secrets\/[^/]+\.key$/.test(path);

/** Kie.ai sells 1,000 credits for $5 (the skills' cost notes use the same rate). */
export const USD_PER_CREDIT = 0.005;

const KIE_PATH = /^api\/v1\/[A-Za-z0-9/_-]{1,120}$/;
const json = (s: string | undefined) => {
	try {
		return JSON.parse(s ?? "") as Record<string, any>;
	} catch {
		return {} as Record<string, any>;
	}
};
const header = (req: Request, n: string) => (req.headers.get(n) ?? "").slice(0, 200) || null;

/** /sync/kie/api/v1/... -> https://api.kie.ai/api/v1/... with the factory's key. POSTs (paid tasks) are logged; a
 *  record-info answer for a logged task fills in its final state and the credits Kie charged. */
export async function kieProxy(req: Request, e: Env, by: string, rest: string): Promise<Response> {
	const key = (e as unknown as Record<string, string | undefined>).KIE_API_KEY;
	if (!key) return bad("the factory's Kie key is not set (owner: wrangler secret put KIE_API_KEY)", 503);
	if (!KIE_PATH.test(rest) || (req.method !== "GET" && req.method !== "POST")) return bad("not a Kie API path", 404);
	const body = req.method === "POST" ? await req.text() : undefined;
	const r = await fetch(`https://api.kie.ai/${rest}${new URL(req.url).search}`, { method: req.method, headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" }, body });
	const text = await r.text();
	if (body !== undefined) {
		const b = json(body);
		const prompt = String(b.input?.prompt ?? b.prompt ?? b.style ?? "").slice(0, 500) || null;
		await e.DB.prepare("INSERT INTO kie_calls (at, by, path, model, task_id, project, prompt, status, host) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)")
			.bind(Date.now(), by, rest, String(b.model ?? "").slice(0, 80) || null, String(json(text).data?.taskId ?? "").slice(0, 80) || null, header(req, "X-VF-Project"), prompt, r.status, header(req, "X-VF-Client"))
			.run();
	} else if (/record-?info$/i.test(rest)) {
		const d = json(text).data ?? {};
		const st = String(d.state ?? d.status ?? "").toLowerCase();
		const final = /success|fail|error/.test(st) ? (st.includes("success") ? "success" : "fail") : null;
		const credits = Number(d.creditsConsumed ?? d.costCredits ?? d.credits);
		if (final && d.taskId)
			await e.DB.prepare("UPDATE kie_calls SET state = ?, credits = COALESCE(?, credits) WHERE task_id = ? AND state IS NULL")
				.bind(final, Number.isFinite(credits) ? credits : null, String(d.taskId))
				.run();
	}
	return new Response(text, { status: r.status, headers: { "Content-Type": r.headers.get("Content-Type") ?? "application/json" } });
}

type JobRow = { id: string; created_at: number; created_by: string | null; title: string; brief: string | null; style: string; state: string; cost_usd: number | null; client: string | null; project: string | null; drive_link: string | null };
type KieRow = { at: number; by: string; model: string | null; project: string | null; host: string | null; credits: number | null; state: string | null; prompt: string | null };

const since = (days: number) => Date.now() - Math.max(1, Math.min(365, days || 30)) * 86400_000;
const jobsSince = (db: D1Database, t: number) =>
	db.prepare("SELECT id, created_at, created_by, title, brief, style, state, cost_usd, client, project, drive_link FROM jobs WHERE created_at > ? ORDER BY created_at DESC LIMIT 3000").bind(t).all<JobRow>();

/** Owner report for `vf usage`: every job and Kie use per person and project; ?by= lists one person's calls in full. */
export async function usage(db: D1Database, days: number, by?: string | null) {
	const t = since(days);
	const jobs = await jobsSince(db, t);
	const kie = await db
		.prepare("SELECT by, project, model, COUNT(*) AS calls, SUM(credits) AS credits, MIN(at) AS first_at, MAX(at) AS last_at FROM kie_calls WHERE at > ? GROUP BY by, project, model ORDER BY last_at DESC LIMIT 2000")
		.bind(t)
		.all();
	const calls = by
		? (await db.prepare("SELECT at, path, model, project, prompt, status, credits, host FROM kie_calls WHERE by = ? AND at > ? ORDER BY at DESC LIMIT 2000").bind(by, t).all()).results
		: undefined;
	return { since: t, jobs: jobs.results, kie: kie.results, ...(calls ? { calls } : {}) };
}

/** The job folder a job or Kie call belongs to: the last folder name (a stage job made before 2026-12-05 has it as
 *  the last word of its title, "stage fathom <folder>"). */
const folderOf = (j: JobRow) => (j.project ? j.project.replace(/[\\/]+$/, "").split(/[\\/]/).pop()! : j.style === "stage" ? (j.title.trim().split(/\s+/).pop() ?? null) : null);
const segments = (p: string | null) => new Set((p ?? "").split(/[\\/\s]+/).filter(Boolean));

type Ai = { count: number; credits: number; usd: number; unpriced: number; models: Record<string, number> };
const ai = (): Ai => ({ count: 0, credits: 0, usd: 0, unpriced: 0, models: {} });
const addAi = (a: Ai, k: KieRow) => {
	a.count++;
	a.models[k.model ?? "?"] = (a.models[k.model ?? "?"] ?? 0) + 1;
	if (k.credits == null) a.unpriced++;
	else (a.credits += k.credits), (a.usd += k.credits * USD_PER_CREDIT);
};

/** Everything the dashboard shows: people with roles, each video with its cost breakdown (render, pod steps, AI
 *  generations from the same job folder), and activity not tied to any video. */
export async function report(db: D1Database, days: number, ownerName = "Owner") {
	const t = since(days);
	// the owner's own access key (this Mac's connector) is the same person as the owner's GitHub sign-in
	const same = (id: string | null) => (id === `key:${ownerName}` ? "owner" : id);
	const jobs = (await jobsSince(db, t)).results.map((j) => ({ ...j, created_by: same(j.created_by) }));
	const kie = (await db.prepare("SELECT at, by, model, project, host, credits, state, prompt FROM kie_calls WHERE at > ? ORDER BY at DESC LIMIT 20000").bind(t).all<KieRow>()).results;
	for (const k of kie) k.by = same(k.by)!;
	// keys for automated checks (CI ...) are not people
	const keys = (await db.prepare("SELECT name, role, created_at, revoked_at, last_used_at FROM access_keys WHERE name NOT LIKE 'CI %' AND name != ? ORDER BY created_at").bind(ownerName).all<{ name: string; role: string; created_at: number; revoked_at: number | null; last_used_at: number | null }>()).results;

	const step = (j: JobRow) => ({ id: j.id, at: j.created_at, title: j.title, state: j.state, usd: j.cost_usd ?? 0, client: j.client });
	const videos = jobs
		.filter((j) => j.style !== "stage")
		.map((j) => ({ id: j.id, at: j.created_at, by: j.created_by ?? "unknown", title: j.title, brief: j.brief, style: j.style, state: j.state, client: j.client, folder: folderOf(j), link: j.drive_link, render_usd: j.cost_usd ?? 0, steps: [] as ReturnType<typeof step>[], ai: ai(), total_usd: 0 }));
	const byFolder = new Map(videos.filter((v) => v.folder).map((v) => [`${v.by}\0${v.folder}`, v]));
	const loose = new Map<string, { by: string; folder: string; first: number; last: number; steps: ReturnType<typeof step>[]; ai: Ai; hosts: Set<string>; total_usd: number }>();
	const looseOf = (by: string, folder: string, at: number) => {
		const k = `${by}\0${folder}`;
		const l = loose.get(k) ?? loose.set(k, { by, folder, first: at, last: at, steps: [], ai: ai(), hosts: new Set(), total_usd: 0 }).get(k)!;
		l.first = Math.min(l.first, at);
		l.last = Math.max(l.last, at);
		return l;
	};
	for (const j of jobs.filter((x) => x.style === "stage")) {
		const by = j.created_by ?? "unknown";
		const f = folderOf(j) ?? "(no folder)";
		const v = byFolder.get(`${by}\0${f}`);
		if (v) v.steps.push(step(j));
		else {
			const l = looseOf(by, f, j.created_at);
			l.steps.push(step(j));
			if (j.client) l.hosts.add(j.client);
		}
	}
	for (const k of kie) {
		const segs = segments(k.project);
		const v = videos.find((x) => x.by === k.by && x.folder && segs.has(x.folder));
		if (v) addAi(v.ai, k);
		else {
			const l = looseOf(k.by, k.project ? (k.project.split(/\s+/)[0].split(/[\\/]/).filter(Boolean).pop() ?? k.project) : "(no folder)", k.at);
			addAi(l.ai, k);
			if (k.host) l.hosts.add(k.host);
		}
	}
	for (const v of videos) v.total_usd = v.render_usd + v.steps.reduce((a, s) => a + s.usd, 0) + v.ai.usd;
	const looseList = [...loose.values()].map((l) => ({ ...l, hosts: [...l.hosts], total_usd: l.steps.reduce((a, s) => a + s.usd, 0) + l.ai.usd })).sort((a, b) => b.last - a.last);

	// people: the owner, every access key (removed ones too), and anyone else seen in the period
	const role = new Map<string, string>([["owner", "owner"]]);
	for (const k of keys) role.set(`key:${k.name}`, k.revoked_at ? "removed" : k.role === "read" ? "va" : k.role === "owner" ? "owner" : "team");
	const person = new Map<string, { id: string; name: string; role: string; created_at: number | null; last_used_at: number | null; revoked_at: number | null; machines: Set<string>; videos: number; steps: number; gens: number; gpu_usd: number; ai_usd: number; last: number }>();
	const of = (id: string) => {
		if (!person.has(id)) {
			const k = keys.find((x) => `key:${x.name}` === id);
			person.set(id, { id, name: id === "owner" ? ownerName : id.replace(/^key:/, ""), role: role.get(id) ?? (id === "unknown" ? "unknown" : "github"), created_at: k?.created_at ?? null, last_used_at: k?.last_used_at ?? null, revoked_at: k?.revoked_at ?? null, machines: new Set(), videos: 0, steps: 0, gens: 0, gpu_usd: 0, ai_usd: 0, last: k?.last_used_at ?? 0 });
		}
		return person.get(id)!;
	};
	of("owner");
	for (const k of keys) if (!k.revoked_at) of(`key:${k.name}`); // removed keys show only if they did something in the period
	for (const j of jobs) {
		const p = of(j.created_by ?? "unknown");
		if (j.style === "stage") p.steps++;
		else p.videos++;
		p.gpu_usd += j.cost_usd ?? 0;
		if (j.client) p.machines.add(j.client);
		p.last = Math.max(p.last, j.created_at);
	}
	for (const k of kie) {
		const p = of(k.by);
		p.gens++;
		p.ai_usd += (k.credits ?? 0) * USD_PER_CREDIT;
		if (k.host) p.machines.add(k.host);
		p.last = Math.max(p.last, k.at);
	}
	const people = [...person.values()].map((p) => ({ ...p, machines: [...p.machines] })).sort((a, b) => b.last - a.last);
	const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);
	return {
		since: t,
		usd_per_credit: USD_PER_CREDIT,
		totals: { videos: videos.length, gpu_usd: sum(jobs.map((j) => j.cost_usd ?? 0)), ai_usd: sum(kie.map((k) => (k.credits ?? 0) * USD_PER_CREDIT)), gens: kie.length, unpriced: kie.filter((k) => k.credits == null).length },
		people,
		videos,
		loose: looseList,
	};
}
