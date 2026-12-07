// Synced file bytes in S3-compatible object storage, so a team member needs only an access key, never GitHub.
// The Worker never carries the bytes: it hands out short-lived signed links and clients move files directly to/from
// storage. Object key "blobs/<sha256>"; the index stores asset "b2:<sha256>" (the prefix dates from Backblaze; it just
// means "content-addressed object"). Clients verify every download's sha256.
// Config, first match wins:
//   Cloudflare R2 (another Cloudflare account; free egress, no daily cap): secrets R2_ENDPOINT (the bucket's S3 API
//     link, https://<account>.r2.cloudflarestorage.com/<bucket>), R2_KEY_ID, R2_SECRET.
//   Backblaze B2 (old; free plan caps downloads at 1 GB/day): vars B2_BUCKET, B2_ENDPOINT; secrets B2_KEY_ID, B2_APP_KEY.
import { AwsClient } from "aws4fetch";

export const B2_ASSET = /^b2:([0-9a-f]{64})$/;
const SHA = /^[0-9a-f]{64}$/;
const LINK_S = 3600; // signed links last an hour: enough for a 1.9 GB upload on a slow line
const bad = (msg: string, status = 400) => Response.json({ error: msg }, { status });

type B2Env = { B2_KEY_ID?: string; B2_APP_KEY?: string; B2_BUCKET?: string; B2_ENDPOINT?: string; R2_ENDPOINT?: string; R2_KEY_ID?: string; R2_SECRET?: string };
export type Store = { client: AwsClient; base: string };

export function b2(e: unknown): Store | null {
	const v = e as B2Env;
	if (v.R2_ENDPOINT && v.R2_KEY_ID && v.R2_SECRET) {
		const base = (/^https?:\/\//.test(v.R2_ENDPOINT.trim()) ? v.R2_ENDPOINT.trim() : `https://${v.R2_ENDPOINT.trim()}`).replace(/\/+$/, "");
		return { client: new AwsClient({ accessKeyId: v.R2_KEY_ID.trim(), secretAccessKey: v.R2_SECRET.trim(), service: "s3", region: "auto" }), base };
	}
	if (!v.B2_KEY_ID || !v.B2_APP_KEY || !v.B2_BUCKET || !v.B2_ENDPOINT) return null;
	const region = /^s3\.([a-z0-9-]+)\.backblazeb2\.com$/.exec(v.B2_ENDPOINT)?.[1] ?? "us-west-004";
	return { client: new AwsClient({ accessKeyId: v.B2_KEY_ID, secretAccessKey: v.B2_APP_KEY, service: "s3", region }), base: `https://${v.B2_ENDPOINT}/${v.B2_BUCKET}` };
}

// "blobs": synced skill/kit files (garbage-collected against the index). "footage": footage-job bundles and stage
// returns (`vf footage`, `vf stage`), deleted 3 days after their last use (the 5-min cron, src/index.ts).
export type Prefix = "blobs" | "footage";

async function link(s: Store, method: "GET" | "PUT", sha: string, prefix: Prefix = "blobs", checksum = false) {
	// checksum: the upload must carry x-amz-checksum-sha256 = this sha, so storage refuses bytes that changed after
	// the client hashed them (else they would sit under the wrong name and fail every download's check)
	const headers = checksum ? { "x-amz-checksum-sha256": btoa(String.fromCharCode(...(sha.match(/../g) ?? []).map((h) => parseInt(h, 16)))) } : undefined;
	const r = await s.client.sign(`${s.base}/${prefix}/${sha}?X-Amz-Expires=${LINK_S}`, { method, headers, aws: { signQuery: true } });
	return r.url;
}

/** Signed download link for one synced file stored on its own (not packed), e.g. a style sample video (valid 1 h). */
export const blobLink = (s: Store, sha: string) => link(s, "GET", sha);
/** Signed download links for footage objects (style "footage" pods). */
export const footageLink = (s: Store, sha: string) => link(s, "GET", sha, "footage");
/** Signed upload links for a style "stage" pod's output files (valid 1 h). */
export const footagePutLink = (s: Store, sha: string) => link(s, "PUT", sha, "footage");

/**
 * Chunk cache (renderer/agent/vf-chunks.cjs): a skill render's finished chunk at footage/chunks/<key>.mp4, where the key
 * hashes everything that draws in the chunk's frame range. Signed GET and PUT links only (no HEAD: a long video has
 * hundreds of chunks and the free plan allows 50 subrequests a request); a GET that answers 404 is a miss. Chunks are
 * deleted 7 days after they were stored (chunkGc), hit or not.
 */
export const chunkLinks = async (s: Store, key: string) => {
	const at = `${s.base}/footage/chunks/${key}.mp4?X-Amz-Expires=${LINK_S}`;
	return { get: (await s.client.sign(at, { method: "GET", aws: { signQuery: true } })).url, put: (await s.client.sign(at, { method: "PUT", aws: { signQuery: true } })).url };
};

/** Delete stored chunks older than `days` (at most `limit` per call, one list page). */
export async function chunkGc(s: Store, days = 7, limit = 15, startAfter = "") {
	const r = await s.client.fetch(`${s.base}?list-type=2&prefix=footage/chunks/${startAfter ? `&start-after=footage/chunks/${startAfter}` : ""}`);
	if (r.status !== 200) throw new Error(`list failed (${r.status})`);
	const cutoff = Date.now() - days * 86400_000;
	const gone: string[] = [];
	for (const m of (await r.text()).matchAll(/<Contents>([\s\S]*?)<\/Contents>/g)) {
		const key = /<Key>(footage\/chunks\/[0-9a-f]{64}\.mp4)<\/Key>/.exec(m[1])?.[1];
		const at = Date.parse(/<LastModified>([^<]+)<\/LastModified>/.exec(m[1])?.[1] ?? "");
		if (key && at < cutoff && gone.length < limit) gone.push(key);
	}
	for (const k of gone) await s.client.fetch(`${s.base}/${k}`, { method: "DELETE" });
	return { deleted: gone.length };
}

/** Does footage/<sha> exist? (submit_job checks a footage plan's manifest before a pod is rented for it.) */
export async function footageExists(s: Store, sha: string) {
	return (await s.client.fetch(`${s.base}/footage/${sha}`, { method: "HEAD" })).status === 200;
}

/** The footage object's bytes as text (the bundle manifest), or null if absent. */
export async function footageText(s: Store, sha: string) {
	const r = await s.client.fetch(`${s.base}/footage/${sha}`);
	return r.status === 200 ? r.text() : null;
}

/**
 * Finished style renders of host videos (`vf footage --host`), so a host-only fix never renders the style again: the
 * pod stores the style mp4 as footage/<sha256> and records "style-cache/<style key>" -> {sha256, size}; the style key
 * hashes the bundle without the host files. `vf footage` looks the key up and ships the stored render in the bundle.
 * The pointer is ~80 bytes and outlives its object harmlessly: a lookup HEADs the object (and refreshes its age).
 */
export async function styleCacheGet(s: Store, key: string): Promise<{ sha256: string; size: number } | null> {
	if (!SHA.test(key)) return null;
	const r = await s.client.fetch(`${s.base}/style-cache/${key}`);
	if (r.status !== 200) return null;
	const v = (await r.json().catch(() => null)) as { sha256?: string } | null;
	if (!v?.sha256 || !SHA.test(v.sha256)) return null;
	const head = await s.client.fetch(`${s.base}/footage/${v.sha256}`, { method: "HEAD" });
	if (head.status !== 200) return null;
	await touch(s, `footage/${v.sha256}`);
	return { sha256: v.sha256, size: Number(head.headers.get("Content-Length") ?? 0) };
}
/** Record a style render the pod has stored (footage/<sha256> must exist). */
export async function styleCachePut(s: Store, key: string, sha256: string): Promise<string | null> {
	if (!SHA.test(key) || !SHA.test(sha256)) return "key and sha256: sha256 hex strings";
	const head = await s.client.fetch(`${s.base}/footage/${sha256}`, { method: "HEAD" });
	if (head.status !== 200) return `footage/${sha256} is not stored (${head.status})`;
	const size = Number(head.headers.get("Content-Length") ?? 0);
	const r = await s.client.fetch(`${s.base}/style-cache/${key}`, { method: "PUT", body: JSON.stringify({ sha256, size, at: Date.now() }), headers: { "Content-Type": "application/json" } });
	return r.ok ? null : `storage refused the record (${r.status})`;
}

/** Reset an object's LastModified: S3 CopyObject onto itself with REPLACE metadata (server-side, up to 5 GB). */
async function touch(s: Store, key: string) {
	const bucket = new URL(s.base).pathname.replace(/^\/+|\/+$/g, "");
	const r = await s.client.fetch(`${s.base}/${key}`, { method: "PUT", headers: { "x-amz-copy-source": `/${bucket}/${key}`, "x-amz-metadata-directive": "REPLACE" } });
	if (!r.ok) console.error(`touch ${key}: ${r.status} ${(await r.text()).slice(0, 200)}`);
}

/** GET /sync/blob/<sha> → 302 to a signed download link; POST /sync/blob/<sha>/upload → {exists} or {url} to PUT.
 *  Same under /sync/footage/ with prefix "footage". */
export async function blobRoute(req: Request, s: Store | null, parts: string[], prefix: Prefix = "blobs"): Promise<Response> {
	if (!s) return bad("file storage is not configured on this server", 503);
	const [sha, action] = parts;
	if (!SHA.test(sha ?? "")) return bad("bad sha");
	if (!action && req.method === "GET") return new Response(null, { status: 302, headers: { Location: await link(s, "GET", sha, prefix), "Cache-Control": "no-store" } });
	if (action === "upload" && req.method === "POST") {
		const head = await s.client.fetch(`${s.base}/${prefix}/${sha}`, { method: "HEAD" });
		if (head.status === 200) {
			// Re-used footage object: refresh its age (copy onto itself) so the 14-day cleanup never takes it from a live job.
			if (prefix === "footage") await touch(s, `${prefix}/${sha}`);
			return Response.json({ exists: true, asset: `b2:${sha}`, size: Number(head.headers.get("Content-Length") ?? 0) });
		}
		if (head.status !== 404) return bad(`storage check failed (${head.status})`, 502);
		// R2 rejects bytes that do not hash to the name, so a file changed mid-upload never lands under the old hash.
		// Footage clients opt in (?checksum=1): an older vf.mjs sends no checksum header and must keep working.
		const checksum = prefix === "blobs" || new URL(req.url).searchParams.get("checksum") === "1";
		return Response.json({ exists: false, asset: `b2:${sha}`, url: await link(s, "PUT", sha, prefix, checksum), ...(checksum ? { checksum: true } : {}) });
	}
	return bad("not found", 404);
}

/** POST /sync/footage-batch {shas, checksum?}: blobRoute's upload check for up to 20 footage objects in one request
 *  (each costs a HEAD and maybe a touch: 40 of the free plan's 50 subrequests). One Worker request per 20 bundle files
 *  instead of one per file: per-file checks used up the 100k requests/day limit on 2026-12-04. */
export async function footageBatch(s: Store | null, body: Record<string, unknown>): Promise<Response> {
	if (!s) return bad("file storage is not configured on this server", 503);
	const shas = body.shas;
	if (!Array.isArray(shas) || !shas.length || shas.length > 20 || !shas.every((x) => typeof x === "string" && SHA.test(x))) return bad("shas: 1-20 sha256 hex strings");
	const checksum = body.checksum === true;
	const out: Record<string, unknown> = {};
	await Promise.all(
		shas.map(async (sha: string) => {
			const head = await s.client.fetch(`${s.base}/footage/${sha}`, { method: "HEAD" });
			if (head.status === 200) {
				await touch(s, `footage/${sha}`);
				out[sha] = { exists: true };
			} else if (head.status === 404) out[sha] = { exists: false, url: await link(s, "PUT", sha, "footage", checksum), ...(checksum ? { checksum: true } : {}) };
			else out[sha] = { error: `storage check failed (${head.status})` };
		}),
	);
	return Response.json({ results: out });
}

/**
 * Delete stored objects older than `days`: under "blobs", those nothing in the sync index points at; under "footage"
 * (footage bundles, stage returns: only needed while their job runs) all of them. A footage object re-used by a later
 * upload check is touched (blobRoute), so a live job's files are never that old. At most `limit` deletes per call
 * (one Worker run may make ~50 subrequests on the free plan); the next run continues. `startAfter` (a hex prefix of a
 * sha) starts the listing mid-way: a run that reads only a few pages still reaches every object over time.
 */
export async function blobGc(db: D1Database, s: Store, days: number, dry: boolean, prefix: Prefix = "blobs", limit = Infinity, maxPages = Infinity, startAfter = "") {
	const used = prefix === "blobs"
		? new Set((await db.prepare("SELECT DISTINCT asset FROM sync_files WHERE asset LIKE 'b2:%'").all<{ asset: string }>()).results.map((r) => r.asset.slice(3)))
		: new Set((await db.prepare("SELECT sha FROM kept_footage").all<{ sha: string }>()).results.map((r) => r.sha)); // published shared assets never expire
	const cutoff = Date.now() - days * 86400_000;
	const gone: string[] = [];
	let kept = 0, keptBytes = 0, goneBytes = 0, pages = 0;
	let token = "";
	const key = new RegExp(`<Key>${prefix}/([0-9a-f]{64})</Key>`);
	do {
		const from = token ? `&continuation-token=${encodeURIComponent(token)}` : startAfter ? `&start-after=${prefix}/${startAfter}` : "";
		const r = await s.client.fetch(`${s.base}?list-type=2&prefix=${prefix}/${from}`);
		if (r.status !== 200) throw new Error(`list failed (${r.status})`);
		const xml = await r.text();
		pages++;
		for (const m of xml.matchAll(/<Contents>([\s\S]*?)<\/Contents>/g)) {
			const sha = key.exec(m[1])?.[1];
			const at = Date.parse(/<LastModified>([^<]+)<\/LastModified>/.exec(m[1])?.[1] ?? "");
			const size = Number(/<Size>(\d+)<\/Size>/.exec(m[1])?.[1] ?? 0);
			if (!sha) continue;
			if (used.has(sha) || !(at < cutoff) || gone.length >= limit) (kept++, (keptBytes += size));
			else (gone.push(sha), (goneBytes += size));
		}
		token = /<IsTruncated>true<\/IsTruncated>/.test(xml) ? (/<NextContinuationToken>([^<]+)<\/NextContinuationToken>/.exec(xml)?.[1] ?? "") : "";
	} while (token && pages < maxPages && gone.length < limit);
	if (!dry) for (const sha of gone) await s.client.fetch(`${s.base}/${prefix}/${sha}`, { method: "DELETE" });
	return { deleted: gone.length, deleted_bytes: goneBytes, kept, kept_bytes: keptBytes, complete: !token, dry };
}
