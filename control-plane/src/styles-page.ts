// Public style gallery: GET /styles is the same page as `vf samples` (scripts/styles-page.mjs), built live from the synced
// "samples" root, so a sample pushed with `vf push` shows up here by itself. GET /styles/v/<id>.mp4 redirects to a fresh
// signed link (stable URLs; the page never holds a link that expires). No sign-in: only samples and style blurbs are shown.
import { STYLE_REGISTRY } from "../../packages/contract/src/styles";
import { stylesPage } from "../../scripts/styles-page.mjs";
import { b2, blobLink } from "./blobs";
import { skillDoc, skillStyles } from "./mcp";

const HIDDEN = new Set(["custom", "footage", "stage"]);

export async function stylesRoute(req: Request, e: Env, ctx: ExecutionContext): Promise<Response> {
	const url = new URL(req.url);
	const vid = url.pathname.match(/^\/styles\/v\/([a-z0-9-]+)\.mp4$/);
	if (vid) {
		const row = await e.DB.prepare("SELECT asset FROM sync_files WHERE root = 'samples' AND path = ? AND sha IS NOT NULL AND off IS NULL").bind(`${vid[1]}.mp4`).first<{ asset: unknown }>();
		const s = b2(e);
		if (!s || typeof row?.asset !== "string" || !row.asset.startsWith("b2:")) return new Response("no sample", { status: 404 });
		return new Response(null, { status: 302, headers: { Location: await blobLink(s, row.asset.slice(3)), "Cache-Control": "public, max-age=600" } });
	}
	if (url.pathname !== "/styles" && url.pathname !== "/styles/") return new Response("not found", { status: 404 });

	// ponytail: 5-min edge cache keeps skill-doc reads (one per skill style) off most visits; a new sample shows within 5 min
	const key = new Request(`${url.origin}/styles`);
	const hit = await caches.default.match(key);
	if (hit) return hit;

	const rows = await e.DB.prepare("SELECT path, updated_at FROM sync_files WHERE root = 'samples' AND path LIKE '%.mp4' AND path NOT LIKE '%/%' AND sha IS NOT NULL AND off IS NULL").all<{ path: string; updated_at: number }>();
	const s = b2(e);
	const skillIds = await skillStyles(e.DB);
	const skills: Record<string, string> = Object.fromEntries(await Promise.all(skillIds.map(async (id) => [id, ((await skillDoc(e.DB, s, id).catch(() => null)) ?? "").match(/^description:\s*(.+)$/m)?.[1] ?? ""])));
	const reg: Record<string, string> = Object.fromEntries(Object.entries(STYLE_REGISTRY).filter(([id]) => !HIDDEN.has(id)).map(([id, x]) => [id, x.summary]));
	const have = rows.results.map((r) => r.path.slice(0, -4));
	const items = rows.results.map((r) => {
		const id = r.path.slice(0, -4);
		return { id, kind: id in skills ? "Skill" : "Built-in", desc: skills[id] ?? reg[id] ?? "", added: r.updated_at, src: `/styles/v/${id}.mp4` };
	});
	const missing = [...new Set([...Object.keys(reg), ...skillIds])].filter((id) => !have.includes(id)).sort();
	const res = new Response(stylesPage({ items, missing }), { headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "public, max-age=300" } });
	ctx.waitUntil(caches.default.put(key, res.clone()));
	return res;
}
