// VA controls (owner, 2026-12-05): keys never reach read-only (VA) machines, but VAs still make images through the
// factory, which logs every call; the owner sees per person what they made, where, and what it cost
// (GET /sync/usage for `vf usage`, the /admin/usage dashboard from report()).
import { balance as runpodBalance } from "./runpod";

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
export async function kieProxy(req: Request, e: Env, by: string, rest: string, from: { project?: string | null; client?: string | null } = {}): Promise<Response> {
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
			.bind(Date.now(), by, rest, String(b.model ?? "").slice(0, 80) || null, String(json(text).data?.taskId ?? "").slice(0, 80) || null, from.project ?? header(req, "X-VF-Project"), prompt, r.status, from.client ?? header(req, "X-VF-Client"))
			.run();
	} else if (/record-?info$/i.test(rest)) {
		const d = json(text).data ?? {};
		const st = String(d.state ?? d.status ?? "").toLowerCase();
		const final = /success|fail|error/.test(st) ? (st.includes("success") ? "success" : "fail") : null;
		const credits = Number(d.creditsConsumed ?? d.costCredits ?? d.credits);
		if (final && d.taskId)
			await e.DB.prepare("UPDATE kie_calls SET state = ?, credits = COALESCE(?, credits), credits_src = CASE WHEN ? IS NULL THEN credits_src ELSE 'kie' END WHERE task_id = ? AND state IS NULL")
				.bind(final, Number.isFinite(credits) ? credits : null, Number.isFinite(credits) ? credits : null, String(d.taskId))
				.run();
	}
	return new Response(text, { status: r.status, headers: { "Content-Type": r.headers.get("Content-Type") ?? "application/json" } });
}

/** Every 5 minutes: the real RunPod and Kie balances (what was actually charged), then music calls Kie reported no
 *  credits for get their share of the Kie balance drop in the window they were made in. */
export async function snapshotBalances(e: Env) {
	const t = Date.now();
	const key = (e as unknown as Record<string, string | undefined>).KIE_API_KEY;
	const kie = key
		? await fetch("https://api.kie.ai/api/v1/chat/credit", { headers: { Authorization: `Bearer ${key}` } })
				.then((r) => r.json() as Promise<{ data?: unknown }>)
				.then((j) => (typeof j.data === "number" ? j.data : null))
				.catch(() => null)
		: null;
	const rp = await runpodBalance(e).catch(() => null);
	for (const [p, v] of [["runpod", rp], ["kie", kie]] as const)
		if (v != null && Number.isFinite(v)) await e.DB.prepare("INSERT OR REPLACE INTO balances (provider, at, value) VALUES (?, ?, ?)").bind(p, t, v).run();
	await priceFromBalance(e.DB, t);
}

/** Windows that closed 20 min to 24 h ago (Kie has reported what it will by then): unpriced calls in a window share
 *  what the Kie balance dropped in it beyond the calls Kie did price. */
export async function priceFromBalance(db: D1Database, t = Date.now()) {
	const snaps = (await db.prepare("SELECT at, value FROM balances WHERE provider = 'kie' AND at > ? ORDER BY at").bind(t - 1450 * 60_000).all<{ at: number; value: number }>()).results;
	for (let i = 1; i < snaps.length; i++) {
		const [a, b] = [snaps[i - 1], snaps[i]];
		if (b.at > t - 20 * 60_000 || b.at - a.at > 15 * 60_000) continue; // still open, or a gap too long to share fairly
		const calls = (await db.prepare("SELECT rowid AS id, credits FROM kie_calls WHERE at > ? AND at <= ? AND task_id IS NOT NULL AND COALESCE(state, '') != 'fail'").bind(a.at, b.at).all<{ id: number; credits: number | null }>()).results;
		const open = calls.filter((c) => c.credits == null);
		const left = a.value - b.value - calls.reduce((s, c) => s + (c.credits ?? 0), 0);
		if (!open.length || left <= 0) continue;
		const each = Math.round((left / open.length) * 100) / 100;
		for (const c of open) await db.prepare("UPDATE kie_calls SET credits = ?, credits_src = 'balance' WHERE rowid = ? AND credits IS NULL").bind(each, c.id).run();
	}
}

/** What the providers actually charged in the period: the sum of balance drops (a rise is a top-up). */
async function charged(db: D1Database, t: number) {
	const out: Record<string, { usd: number; since: number | null; until: number | null; calc: number }> = {};
	for (const p of ["runpod", "kie"]) {
		const s = (await db.prepare("SELECT at, value FROM balances WHERE provider = ? AND at > ? ORDER BY at").bind(p, t).all<{ at: number; value: number }>()).results;
		let drop = 0;
		for (let i = 1; i < s.length; i++) drop += Math.max(0, s[i - 1].value - s[i].value);
		const from = s[0]?.at ?? null, to = s[s.length - 1]?.at ?? null;
		// the factory's own figure for the same span, to compare: pod time overlapping it x rate, or Kie credits logged in it
		const calc = from == null || to == null ? 0 : p === "runpod"
			? ((await db.prepare("SELECT SUM((MIN(COALESCE(deleted_at, ?2), ?2) - MAX(created_at, ?1)) / 3600000.0 * cost_per_hr) AS usd FROM pods WHERE created_at < ?2 AND COALESCE(deleted_at, ?2) > ?1").bind(from, to).first<{ usd: number | null }>())?.usd ?? 0)
			: ((await db.prepare("SELECT SUM(credits) AS c FROM kie_calls WHERE at > ? AND at <= ?").bind(from, to).first<{ c: number | null }>())?.c ?? 0) * USD_PER_CREDIT;
		out[p] = { usd: p === "kie" ? drop * USD_PER_CREDIT : drop, since: from, until: to, calc };
	}
	return out;
}

type JobRow = { id: string; created_at: number; created_by: string | null; title: string; brief: string | null; style: string; state: string; cost_usd: number | null; client: string | null; project: string | null; drive_link: string | null; skill: string | null; updated_at: number };
type KieRow = { at: number; by: string; model: string | null; project: string | null; host: string | null; credits: number | null; credits_src: string | null; state: string | null; prompt: string | null };

const since = (days: number) => Date.now() - Math.max(1, Math.min(365, days || 30)) * 86400_000;
const jobsSince = (db: D1Database, t: number) =>
	db.prepare("SELECT id, created_at, created_by, title, brief, style, state, cost_usd, client, project, drive_link, updated_at, json_extract(plan_json, '$.scenes[0].props.skill') AS skill FROM jobs WHERE created_at > ? ORDER BY created_at DESC LIMIT 3000").bind(t).all<JobRow>();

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

type Ai = { count: number; credits: number; usd: number; unpriced: number; from_balance: number; models: Record<string, { n: number; usd: number }> };
const ai = (): Ai => ({ count: 0, credits: 0, usd: 0, unpriced: 0, from_balance: 0, models: {} });
const addAi = (a: Ai, k: KieRow) => {
	const usd = (k.credits ?? 0) * USD_PER_CREDIT;
	const m = (a.models[k.model ?? "other"] ??= { n: 0, usd: 0 });
	m.n++;
	m.usd += usd;
	a.count++;
	if (k.credits == null) a.unpriced++;
	else (a.credits += k.credits), (a.usd += usd);
	if (k.credits_src === "balance") a.from_balance++;
};

/** A video's timer: finished when its last final render is done; a newer render still running reopens it. */
export function timer(started: number, renders: { at: number; state: string; done_at: number | null }[]) {
	const done = renders.filter((r) => r.done_at != null).sort((a, b) => b.at - a.at)[0];
	const busy = renders.some((r) => !["done", "failed", "cancelled"].includes(r.state) && (!done || r.at > done.at));
	const finished = done && !busy ? done.done_at! : null;
	started = Math.min(started, ...renders.map((r) => r.at)); // a render older than the mark: the video began earlier
	return { started, finished, took_ms: finished == null ? null : finished - started };
}

/** A style sample, probe, drill or other internal test, told by its title; kept apart from real videos in the timers. */
export const isTest = (title: string) => /\b(sample|test|probe|drill|requal|qual|dummy|internal|cachefix|speed-upgrade)\b/i.test(title);
/** A video not finished counts as running only while its Claude session works (a heartbeat on every tool call, at
 *  most every 2 min) or a pod job of it is active; with no activity for 15 min it was stopped. */
export const ACTIVE_MS = 15 * 60_000;
/** A pod job not done/failed/cancelled counts as active for 12 h at most (a lost job never keeps a video running). */
const JOB_MS = 12 * 3600_000;
export function videoStatus(now: number, finished: number | null, lastActivity: number, jobs: { at: number; state: string }[]) {
	if (finished != null) return "finished";
	const busy = jobs.some((j) => !["done", "failed", "cancelled"].includes(j.state) && now - j.at < JOB_MS);
	return busy || now - lastActivity < ACTIVE_MS ? "running" : "stopped";
}

/** Where a video's start comes from: "asked" (the timer mark: when the owner asked), "activity" (the first recorded work
 *  in its own folder: the real start was earlier, so its time is a lower bound) or "unknown" (a render not tied to a
 *  folder, matched by title or time: no start or duration is claimed for it). */
export const startSrc = (marked: boolean, folder: string | null, renders: { matched: string | null }[]) =>
	marked ? "asked" : folder && renders.every((r) => r.matched === "folder") ? "activity" : "unknown";

/** Everything the dashboard shows. The unit is a project: one job folder with its final renders, the pod steps run
 *  for it and the AI pictures, clips and music made in it. A render from before renders recorded their folder is
 *  matched by its title (the folder name in it), else to the only project of that skill busy in the 48 hours before it. */
export async function report(db: D1Database, days: number, ownerName = "Owner") {
	const t = since(days);
	// the owner's own access key (this Mac's connector) is the same person as the owner's GitHub sign-in
	const same = (id: string | null) => (id === `key:${ownerName}` ? "owner" : (id ?? "unknown"));
	const jobs = (await jobsSince(db, t)).results.map((j) => ({ ...j, created_by: same(j.created_by) }));
	const kie = (await db.prepare("SELECT at, by, model, project, host, credits, credits_src, state, prompt FROM kie_calls WHERE at > ? ORDER BY at DESC LIMIT 20000").bind(t).all<KieRow>()).results;
	for (const k of kie) k.by = same(k.by);
	// keys for automated checks (CI ...) are not people
	const keys = (await db.prepare("SELECT name, role, created_at, revoked_at, last_used_at FROM access_keys WHERE name NOT LIKE 'CI %' AND name != ? ORDER BY created_at").bind(ownerName).all<{ name: string; role: string; created_at: number; revoked_at: number | null; last_used_at: number | null }>()).results;

	type Item = { id: string; at: number; title: string; state: string; usd: number; client: string | null; done_at: number | null };
	type Render = Item & { brief: string | null; style: string; skill: string | null; link: string | null; matched: "folder" | "title" | "time" | null };
	type Project = { key: string; by: string; folder: string | null; name: string; skill: string | null; first: number; last: number; renders: Render[]; steps: Item[]; ai: Ai; hosts: Set<string>; render_usd: number; steps_usd: number; total_usd: number };
	const projects = new Map<string, Project>();
	const proj = (by: string, folder: string | null, at: number, name = folder ?? "(no folder)", skill: string | null = null) => {
		const key = `${by}\0${folder ?? name}`;
		const p = projects.get(key) ?? projects.set(key, { key, by, folder, name, skill, first: at, last: at, renders: [], steps: [], ai: ai(), hosts: new Set(), render_usd: 0, steps_usd: 0, total_usd: 0 }).get(key)!;
		p.first = Math.min(p.first, at);
		p.last = Math.max(p.last, at);
		p.skill ??= skill;
		return p;
	};
	const item = (j: JobRow): Item => ({ id: j.id, at: j.created_at, title: j.title, state: j.state, usd: j.cost_usd ?? 0, client: j.client, done_at: j.state === "done" ? j.updated_at : null });
	// oldest step first: a project's style is its first step's skill (a later step may run on another skill's engine,
	// e.g. doomsday on gta's); the host cleaner ("host") names no style
	for (const j of jobs.filter((x) => x.style === "stage").sort((a, b) => a.created_at - b.created_at)) {
		const sk = j.skill ?? j.title.split(/\s+/)[1] ?? null;
		const p = proj(j.created_by!, folderOf(j), j.created_at, undefined, sk === "host" ? null : sk);
		p.steps.push(item(j));
		p.steps_usd += j.cost_usd ?? 0;
		if (j.client) p.hosts.add(j.client);
	}
	const stepsOf = [...projects.values()];
	for (const j of jobs.filter((x) => x.style !== "stage").sort((a, b) => a.created_at - b.created_at)) {
		const skill = j.style === "footage" ? j.skill : null;
		const r: Render = { ...item(j), brief: j.brief, style: j.style, skill, link: j.drive_link, matched: null };
		let p: Project | undefined;
		const f = folderOf(j);
		if (f) (p = proj(j.created_by!, f, j.created_at, undefined, skill)), (r.matched = "folder");
		else {
			// an older render: the project of this person whose folder name is in the render's title ("sampoong" in "The
			// Sampoong Store Collapse"), else the only project of this skill with pod steps in the 48 h before it
			const words = new Set(j.title.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean));
			const mine = stepsOf.filter((c) => c.by === j.created_by && (!skill || c.skill === skill) && c.folder);
			p = mine.find((c) => c.folder!.toLowerCase().split(/[^a-z0-9]+/).some((w) => w.length >= 4 && words.has(w)));
			if (p) r.matched = "title";
			else if (skill) {
				const near = mine.filter((c) => c.steps.some((s) => s.at <= j.created_at && j.created_at - s.at < 48 * 3600_000));
				if (near.length === 1) (p = near[0]), (r.matched = "time");
			}
		}
		p ??= proj(j.created_by!, null, j.created_at, j.title, skill ?? j.style);
		p.renders.push(r);
		p.render_usd += r.usd;
		p.last = Math.max(p.last, j.created_at);
		if (j.client) p.hosts.add(j.client);
	}
	for (const k of kie) {
		const segs = segments(k.project);
		const p = [...projects.values()].find((x) => x.by === k.by && x.folder && segs.has(x.folder)) ??
			proj(k.by, k.project ? (k.project.split(/\s+/)[0].split(/[\\/]/).filter(Boolean).pop() ?? k.project) : null, k.at);
		addAi(p.ai, k);
		p.first = Math.min(p.first, k.at);
		p.last = Math.max(p.last, k.at);
		if (k.host) p.hosts.add(k.host);
	}
	// timers: started = the `vf timer start` mark, else the first logged activity; finished = the last final render done
	const starts = (await db.prepare("SELECT by, folder, at, title, beat FROM video_starts WHERE at > ?").bind(t).all<{ by: string; folder: string; at: number; title: string | null; beat: number | null }>()).results;
	const marked = new Map<string, number>();
	for (const s of starts) {
		const p = proj(same(s.by), s.folder, s.at, s.title ?? s.folder);
		if (s.title) p.name = s.title;
		if (s.beat) p.last = Math.max(p.last, s.beat);
		marked.set(p.key, s.at);
	}
	const now = Date.now();
	// a render guessed into a folder (by title or time) never times a video with a known start: only renders that
	// recorded the folder do; with no known start, any render gives the finish (no duration is claimed then)
	const list = [...projects.values()]
		.map((p) => ({ p, src: startSrc(marked.has(p.key), p.folder, p.renders) }))
		.map(({ p, src }) => ({ p, src, tm: timer(marked.get(p.key) ?? p.first, src === "unknown" ? p.renders : p.renders.filter((r) => r.matched === "folder")) }))
		.map(({ p, src, tm }) => ({ ...p, ...tm, status: videoStatus(now, tm.finished, p.last, [...p.steps, ...p.renders]), marked: marked.has(p.key), start_src: src, hosts: [...p.hosts], renders: p.renders.sort((a, b) => b.at - a.at), steps: p.steps.sort((a, b) => b.at - a.at), total_usd: p.render_usd + p.steps_usd + p.ai.usd }))
		.sort((a, b) => b.last - a.last);

	// people: the owner, every access key (removed ones only if they did something), anyone else seen in the period
	const role = new Map<string, string>([["owner", "owner"]]);
	for (const k of keys) role.set(`key:${k.name}`, k.revoked_at ? "removed" : k.role === "read" ? "va" : k.role === "owner" ? "owner" : "team");
	type Person = { id: string; name: string; role: string; created_at: number | null; last_used_at: number | null; machines: Set<string>; projects: number; renders: number; steps: number; gens: number; render_usd: number; steps_usd: number; ai_usd: number; last: number };
	const person = new Map<string, Person>();
	const of = (id: string) => {
		if (!person.has(id)) {
			const k = keys.find((x) => `key:${x.name}` === id);
			person.set(id, { id, name: id === "owner" ? ownerName : id.replace(/^key:/, ""), role: role.get(id) ?? (id === "unknown" ? "unknown" : "github"), created_at: k?.created_at ?? null, last_used_at: k?.last_used_at ?? null, machines: new Set(), projects: 0, renders: 0, steps: 0, gens: 0, render_usd: 0, steps_usd: 0, ai_usd: 0, last: k?.last_used_at ?? 0 });
		}
		return person.get(id)!;
	};
	of("owner");
	for (const k of keys) if (!k.revoked_at) of(`key:${k.name}`);
	for (const p of list) {
		const x = of(p.by);
		x.projects++;
		x.renders += p.renders.length;
		x.steps += p.steps.length;
		x.gens += p.ai.count;
		x.render_usd += p.render_usd;
		x.steps_usd += p.steps_usd;
		x.ai_usd += p.ai.usd;
		for (const h of p.hosts) x.machines.add(h);
		x.last = Math.max(x.last, p.last);
	}
	const people = [...person.values()].map((p) => ({ ...p, machines: [...p.machines], total_usd: p.render_usd + p.steps_usd + p.ai_usd })).sort((a, b) => b.total_usd - a.total_usd || b.last - a.last);
	const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);
	return {
		since: t,
		now,
		usd_per_credit: USD_PER_CREDIT,
		charged: await charged(db, t),
		totals: {
			render_usd: sum(list.map((p) => p.render_usd)),
			steps_usd: sum(list.map((p) => p.steps_usd)),
			ai_usd: sum(list.map((p) => p.ai.usd)),
			renders: sum(list.map((p) => p.renders.length)),
			gens: kie.length,
			unpriced: kie.filter((k) => k.credits == null).length,
			matched: { folder: 0, title: 0, time: 0, none: 0, ...Object.fromEntries(["folder", "title", "time", "none"].map((m) => [m, sum(list.map((p) => p.renders.filter((r) => (r.matched ?? "none") === m).length))])) },
		},
		people,
		projects: list,
	};
}

/** Every video's timer for `vf timers` and the live /admin/usage/timers page. A video has a timer mark or a final
 *  render (a folder with only pod steps is prep or a test); samples and tests are flagged by title. */
export async function timers(db: D1Database, days: number, ownerName = "Owner") {
	const r = await report(db, days, ownerName);
	const name = new Map(r.people.map((x) => [x.id, x.name]));
	return {
		since: r.since,
		now: r.now,
		videos: r.projects
			.filter((x) => x.marked || x.renders.length)
			.map((x) => {
				const title = x.marked ? x.name : (x.renders[0]?.title ?? x.name);
								const known = x.start_src !== "unknown";
				return { by: name.get(x.by) ?? x.by, folder: x.folder, title, test: isTest(title), status: x.status, start_src: x.start_src, skill: x.skill, started: known ? x.started : null, finished: x.finished, last: x.last, took_ms: known ? x.took_ms : null, renders: x.renders.length, usd: x.total_usd, link: x.renders.find((y) => y.link)?.link ?? null };
			}),
	};
}
