// Owner preferences as text (pure; used by scripts/vf.mjs `prefs` and the session-start hook, tested in scripts/test).
// prefs: [{id, scope: "global" | <style id>, text}]

const lines = (ps) => ps.map((p) => `  #${p.id} ${p.text}`).join("\n");

/** Every scope (global first), or with `style`: global + that style only (`vf prefs <style>`). */
export function prefsText(prefs, style = null) {
	if (style) prefs = prefs.filter((p) => p.scope === "global" || p.scope === style);
	const by = {};
	for (const p of prefs) (by[p.scope] ??= []).push(p);
	const scopes = Object.keys(by).sort((a, b) => (a === "global" ? -1 : b === "global" ? 1 : a.localeCompare(b)));
	if (!scopes.length) return "(no owner preferences saved yet)";
	return scopes.map((s) => `${s}:\n` + lines(by[s])).join("\n") + (style && !by[style] ? `\n(no preferences saved for style "${style}")` : "");
}

/**
 * Session start: the global preferences in full, the style preferences as a one-line index (printing every style's
 * full text was ~49 KB of context in every session). A style's own rules load when that style is chosen:
 * `vf prefs <style>`, the connector's style_guide, or the skill's "live owner preferences first" step.
 */
export function prefsSessionText(prefs) {
	const glob = prefs.filter((p) => p.scope === "global");
	const counts = {};
	for (const p of prefs) if (p.scope !== "global") counts[p.scope] = (counts[p.scope] ?? 0) + 1;
	const idx = Object.keys(counts).sort().map((s) => `${s} ${counts[s]}`).join(", ");
	return "global:\n" + (glob.length ? lines(glob) : "  (none)") +
		(idx ? `\nstyle prefs: ${idx} — \`node scripts/vf.mjs prefs <style>\` prints them (global + that style); style_guide and the skills load them.` : "") +
		"\nFIRST STEP once a style is chosen (or a style's skill or job is used): run `node scripts/vf.mjs prefs <style>` and follow every rule it prints; they override older skill text.";
}
