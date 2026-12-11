# Video Factory — LLM handoff pack

Give these files to an LLM (e.g. Claude Code) so it understands the whole Video Factory before touching it.
Written 2026-12-10 from the source (git `main`, ~454 tracked files, ~396 commits), the synced skills
(`~/.claude/skills/*`), `style-kits/`, the live owner preferences and a REA static pass.

## Read order
| File | Answers |
|------|---------|
| `01-ARCHITECTURE.md` | What the system is, its parts, how one video flows end to end (diagrams) |
| `02-TECH-STACK.md` | Languages, runtimes, libraries, cloud services and where each is used |
| `03-FOLDER-STRUCTURE.md` | Annotated tree; what is git vs synced store vs local-only; hooks |
| `04-FILE-REFERENCE.md` | One line per file: what it does; every `vf.mjs` subcommand; skill files |
| `05-STYLES.md` | Every style (registry, kit, skill), its look, inputs, sources, mix; global visual/audio rules |
| `06-CREATING-A-STYLE.md` | How a new style is made and refined, with commands and templates |
| `07-SETUP-ACCOUNTS-KEYS.md` | Every account/website/login, every key (names only), installer flow, owner vs team vs VA |
| `08-ERRORS-AND-FIXES.md` | Real problems hit, root causes, fixes; "What made it fast" |
| `09-REA-ANALYSIS.md` | REA reverse-engineering pass + map of every external host the code calls |
| `10-RECENT-IMPROVEMENTS.md` | Speed work 2026-12-07 → 12-11: what is built, test results, open issues, next steps |

## Prompt to paste with the pack
> You are joining the Video Factory project. Read 00-README.md, then 01 to 10 in order. Treat the live owner
> preferences (`node scripts/vf.mjs prefs`, or the `project_brief` / `style_guide` MCP tools) as overriding anything
> in these files. Never print or commit secret values. Before changing code, confirm the file you are about to edit
> exists and still matches 04-FILE-REFERENCE.md.

## Five facts that matter most
1. **The Mac/PC only orchestrates.** Every render and compute step runs on RunPod pods (prefs #124, #196).
2. **The control plane is a Cloudflare Worker** (`control-plane/`) with D1 + R2; it exposes the Video Factory MCP
   server, sync, jobs and admin dashboards.
3. **Two style families:** registry styles rendered by `renderer/`, and skill styles that carry their own engine in
   `~/.claude/skills/<style>/` (synced store, not git).
4. **Owner preferences are live in the cloud**, numbered (#1 … #205), and override docs, CLAUDE.md and memory.
5. **One chat runs a whole video** without stops (pref #194, `vf-workflow` skill): plan → source → build → QA,
   each stage in a fresh subagent joined by `jobs/<job>/HANDOFF.md`.

## Known conflicts between docs and code/prefs (newest wins)
- CLAUDE.md allows credited CC BY footage and good-steward on-screen channel credits (#123), but pref #203 (newer)
  bans all credits and attribution-required licences.
- Spec says GPU pods first; the code tries CPU pods first for CPU-only steps (pref #196 placement).
- `control-plane/wrangler.jsonc` still carries Backblaze B2 settings; live storage is Cloudflare R2.
- Some style bibles set music louder than pref #110 or master at -18 LUFS vs pref #72's -14 (see 05).
- gta uses Rockstar trailer footage; no pref found exempting it from #94.

## Security note
No secret values are in this pack: only the names of env vars, wrangler secrets and `secrets/` files. Keep it
that way when editing. Real keys live in wrangler secrets, `secrets/` (git-ignored, mode 700) and the synced store.
