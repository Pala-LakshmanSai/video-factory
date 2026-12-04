// Windows has no rsync; the skills' bundle.sh files use only `rsync -a [--include P] [--exclude P] SRC DST`.
// This does that subset: first matching filter wins (rsync's rule), patterns match the basename, "dir/" only dirs,
// SRC without a trailing slash lands as DST/basename(SRC). install.ps1 puts this folder on PATH (Windows only).
// ponytail: no anchored (/x) or ** patterns, no deletes; add them if a bundle.sh ever needs them.
import { cpSync, mkdirSync, readdirSync, statSync } from "node:fs";
import { basename, join } from "node:path";

const rules = [], pos = [];
const a = process.argv.slice(2);
for (let i = 0; i < a.length; i++) {
	const m = /^--(include|exclude)(?:=(.*))?$/.exec(a[i]);
	if (m) rules.push([m[1] === "include", m[2] ?? a[++i]]);
	else if (!a[i].startsWith("-")) pos.push(a[i]);
}
if (pos.length !== 2) { console.error("rsync (vf stand-in): need exactly SRC DST"); process.exit(1); }
const re = (p) => new RegExp("^" + p.replace(/[.+^${}()|[\]\\]/g, "\\$&").replace(/\*/g, "[^/]*").replace(/\?/g, "[^/]") + "$");
const compiled = rules.map(([inc, p]) => [inc, p.endsWith("/"), re(p.replace(/\/$/, ""))]);
const keep = (name, dir) => { for (const [inc, dirOnly, r] of compiled) if ((!dirOnly || dir) && r.test(name)) return inc; return true; };

function copy(src, dst) {
	const dir = statSync(src).isDirectory();
	if (!keep(basename(src), dir)) return;
	if (!dir) { cpSync(src, dst); return; }
	mkdirSync(dst, { recursive: true });
	for (const n of readdirSync(src)) copy(join(src, n), join(dst, n));
}
const [src, dst] = pos;
if (/[\\/]$/.test(src)) { mkdirSync(dst, { recursive: true }); for (const n of readdirSync(src)) copy(join(src, n), join(dst, n)); }
else copy(src, join(dst, basename(src)));
