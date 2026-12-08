# Sync: the same project in every Claude account

Every Claude account (Claude Code on any Mac, and claude.ai Projects) sees the same styles, skills, kits,
preferences and instructions, kept current automatically. One credential: the owner's GitHub login, or a personal access key per team member
(no GitHub account needed).

## What lives where

| What | Source of truth | How it reaches every account |
|---|---|---|
| Code, registry styles (`renderer/styles/`), engines, docs, `CLAUDE.md`, prompts | git (`main` on GitHub) | Claude Code: SessionStart hook fast-forwards `main`. claude.ai: CI publishes `docs/**` live (below). |
| Owner preferences ("flatglow: captions never cover characters") | D1 table `prefs` in the control plane | Claude Code: printed into every session by the SessionStart hook, and a preference added or retired from any account while a session is open is announced with the next prompt (UserPromptSubmit hook). claude.ai: `project_brief` / `style_guide` MCP tools. Changes are instant. |
| Skills (every `~/.claude/skills/<name>` listed under "server roots" by `vf status`) and `style-kits/` | file index in D1 (`sync_files`), bytes in Cloudflare R2 (bucket `video-factory-files`, on a separate Cloudflare account; older versions in GitHub release assets) | `scripts/vf` pulls on session start and again (files only, at most once a minute, background) with each prompt in an open session; pushes after every turn (background). |
| Live instructions for claude.ai Projects (`docs/PROJECT_INSTRUCTIONS.md`), style docs (`docs/styles/*.md`), prompts | git, published to D1 table `docs` by `.github/workflows/docs-sync.yml` | `project_brief`, `style_guide` |
| Style samples (`samples/<style>.mp4`, ~90 s 720p each) | synced root `samples` (R2, one object per file) | every machine gets them on pull; `vf samples` opens a page of them; claude.ai gets a signed link per style in `list_styles` |
| Ops facts about the live factory | `docs/OPS_STATE.md` (git) | git |

Not synced on purpose: rendered videos and job folders (they go to Drive), YouTube reference downloads
(`~/.cache/vf-refs`, other people's videos), dependency folders (`node_modules`, `.venv`, `venv`), and secrets, with one exception: the image skills'
`secrets/kie.key` syncs on purpose (owner, 2026-12-01), so every machine can generate images; anyone with sync access
can read it, and revoking a key does not take back a copy already downloaded. The same holds for the factory's
RunPod key, `secrets/runpod.key` in the repo (root `vf-secrets`, git-ignored, owner 2026-12-04): `vf setup` installs it
as `~/.runpod/config.toml`; renders use the Worker's own `RUNPOD_API_KEY` (docs/SETUP.md "Changing the RunPod key").

## Commands (`scripts/vf <cmd>`, or `node scripts/vf.mjs <cmd>`)

| Command | What it does |
|---|---|
| `setup` | New machine (the one-command installer `curl -fsSL <api>/install \| bash` runs it): checks tools, pulls everything, installs npm deps (repo + skill engines), Playwright browser, whisper/Kokoro models and paper-style's audio venv (`--no-models` skips them), adds the Claude Code connector, runs every skill's check and lists what is still missing. |
| `pull` | Fast-forward git, then download every synced file that changed elsewhere. |
| `push` | Upload local changes in skills/kits and commit them to the index (also runs automatically after each Claude Code turn). |
| `status` | Local changes not pushed yet, conflicts, tracked roots. |
| `assets get\|publish <whisper-model\|sound-library\|voice-models>` | Big shared files (models, the 1.3 GB sound library). The owner publishes each once to object storage (manifest named in `.vf/assets.json`, git); setup fetches them 8 at a time, every file sha256-checked, marker file last, and falls back to the original sources if that fails. Re-publish after changing the library. |
| `prefs` | List live preferences. `pref add <global\|style-id> "<rule>"`, `pref retire <id> "<why>"`. |
| `track <name> <~/.claude/skills/x \| @repo/dir> [--exclude a,b]` | Start syncing a new skill or folder (for every machine). A new style skill needs no command: any `~/.claude/skills/<id>` whose SKILL.md has the "Live owner preferences come first" step is registered on the next push. `untrack <name>` stops (files stay; remove that step first, or it is registered again). |
| `resolve <root:path> --keep local\|remote` (or `--all`) | Settle a conflict (both machines changed the same file). The remote copy waits in `.vf/local/conflicts/`. |
| `docs publish` | Publish docs to claude.ai now (CI does this on every push to `main`). |
| `gc [--days 30] [--yes]` | Delete stored file versions nothing uses any more (keeps storage small). |
| `access add "<name>" [--read-only]` / `access list` / `access remove "<name>"` | Owner: give a team member a personal access key (prints their Windows/Mac install line and connector steps), list keys with their role, revoke one. A `--read-only` key makes videos with every style (pull, renders, pod stages) but cannot change skills, kits, samples or preferences. |
| `prefs --history` | Every preference, retired ones too, with who added and who retired it (from 2026-12-05 on). |
| `usage [--days 30] [--by key:<name>]` | Owner: every video each person started (time, title, brief, style, state, GPU cost) and their Kie.ai generations per project folder; `--by` lists that person's generations one by one with the prompt. |
| `migrate-storage` | Owner, once: move stored files from GitHub release assets to the server's object storage (R2). Safe to re-run. |

## How it stays reliable
- **Compare-and-set commits.** Each change says which version it replaces; if another machine changed that file
  first, the commit is refused and `pull` marks a conflict instead of overwriting anyone's work.
- **Verified downloads.** Every file is checked against its sha256 before it replaces anything (atomic rename).
- **Safety guards.** A missing folder (unmounted drive, skill not installed yet) is never read as "delete
  everything"; deleting more than half of a folder's files needs `--allow-mass-delete`. Files can only ever be
  written inside `~/.claude/skills/` or this repo (enforced by both the server and the client).
- **Incremental.** The index is versioned; a pull asks only for changes since the last one. Unchanged files are
  recognised by size + mtime without rehashing. Transfers run 8 at a time with retries.
- **Auth.** `/sync/*` accepts a personal access key (`vfk_...`, stored only as a SHA-256 hash in D1 `access_keys`,
  revocable), or a GitHub token with **Write** access to this repo (the owner or a Write collaborator; read access
  is not enough, so the repo can be public). Managing keys is owner-only. CI publishes docs with its own
  `VF_DOCS_TOKEN` secret (Worker: `DOCS_PUBLISH_TOKEN`), which can publish docs and nothing else. The connector
  accepts a GitHub sign-in or the access key (pasted on its sign-in page, or `Authorization: Bearer vfk_...`).
- **File bytes never pass through the server.** It hands out signed R2 links valid for 1 hour; clients
  upload and download directly. R2 keys are Worker secrets (`R2_ENDPOINT`, `R2_KEY_ID`, `R2_SECRET`; the token
  needs Object Read & Write on the bucket), never on a PC. Without them the Worker falls back to Backblaze B2
  (`B2_KEY_ID`, `B2_APP_KEY`), which the files left on 2026-11-25.
- **Hooks never block work, and no edit is left behind.** SessionStart always pulls (waiting for a push that is still
  running), waits at most 40 s, then lets a big download finish in the background. Every Stop queues a background push:
  at most one runs and one waits behind it, and the waiting one reads the folders only once it starts, so it carries
  every edit made meanwhile (a session's last turn included). Logs: `.vf/local/sync.log`.
- **State is per machine.** `.vf/local/state-<id>.json`, with the id in `~/.video-factory/machine-id`: the checkout
  may sit on a drive that moves between Macs, but `~/.claude/skills` does not move with it. A machine with no record of
  a file never overwrites or resurrects anything: a differing local copy becomes a conflict.
- **Git keeps flowing.** A machine with local commits it cannot push (team members have no Write access) gets them
  rebased onto new upstream commits automatically; if that does not apply cleanly, a team machine keeps them on a
  `vf-local-<time>` branch and follows main again (the owner's machine is left alone and the session-start line says so).
- **Only the owner retires preferences** (CLI and claude.ai); team members can add them. Each preference records who added and retired it.
- **Only the owner rewrites shared things.** Publishing docs (they include the installers), deleting a root or pointing
  it elsewhere, and storage cleanup are owner-only; a team key can add skills, preferences and file changes. Uploads
  carry their sha256 so storage refuses bytes that changed after hashing; names Windows cannot hold never sync.
- **Big deletions wait for a person.** An after-turn push holds back more than 5 deletions in one skill and says so at
  the next session start; one `vf push` confirms them.
- **Failures show.** A pull or push that fails writes its error where the next session-start line reports it.
- **Stale commits never block.** A change the server refuses (someone changed the file first) is marked as a conflict
  at once and the rest of the batch is sent again; content the server already has is simply recorded.

## Giving a team member access (no GitHub needed)
Owner runs `node scripts/vf.mjs access add "Priya"` (or asks Claude to). It prints a ready-to-send message with
their personal install line for Windows and Mac and the connector steps; the key is in the line. They paste it,
sign in to Claude, done. Revoke any time: `node scripts/vf.mjs access remove "Priya"` (sync and connector stop
working for that key at once). One key per name; `access add` again replaces it.

## Giving another GitHub account access (alternative)
1. GitHub → the repo → Settings → Collaborators → Add people (username or email) with the **Write** role. Write is
   needed: synced file bytes live in draft releases, which only Write collaborators can see. They accept the invite.
   That alone covers git, `scripts/vf` sync and the installer.
2. The claude.ai / Claude Code connector: add their GitHub login or verified email to the Worker secret `MCP_USERS`
   (comma-separated; `cd control-plane && npx wrangler secret put MCP_USERS`). Not in git on purpose.
The owner (`ALLOWED_GITHUB_LOGIN`) always has access; the /admin page stays owner-only.

## Limits
- One file up to 1.9 GB (R2 allows 5 GB per signed upload). R2 free tier: 10 GB stored, downloads always free (no
  egress fee, no daily cap); run `vf gc --yes` now and then.
- Why not Backblaze: its free plan caps downloads at 1 GB/day (Caps & Alerts page, cap $0), and a fresh install
  pulls ~0.9 GB, so on 2026-11-25 downloads stopped with 403 `AccessDenied` "download bandwidth or transaction
  (Class B) cap exceeded". Moved to R2 the same day.
- Sessions started outside this repo (video job folders): `vf setup` adds two user-level Claude Code hooks
  (`~/.claude/settings.json` → `~/.video-factory/hook.mjs`) that pull skill updates at session start and with each prompt (at most once a minute) and push skill edits after each turn, silently and in the background; they do nothing inside this repo or when it is unreachable.
  Those sessions see no preference text, so every style skill's SKILL.md starts with a "Live owner preferences come
  first" step (the connector's `style_guide`, or `vf prefs`); new skills must keep it. `vf hooks` re-installs them
  (needed only if the repo folder moves).
- An existing claude.ai Project created before 2026-11-18 should replace its instructions with the one-line bootstrap in
  `docs/prompts/NEW_ACCOUNT_SETUP.md` (part B) once. Even without it, the connector's server instructions tell
  Claude to call `project_brief` first, and `acquire_gpu` / `list_styles` point at the live `style_guide`.
- `GET /team` serves the team guide `docs/team-setup.html`; `GET /install` serves `scripts/install.sh` as published by `docs publish` (CI, on every push to main touching it).

## VAs (read-only keys, owner 2026-12-05)

`vf access add "<name>" --read-only` makes a VA key. A VA machine pulls every style and makes videos, but:
- it changes nothing shared: commits, roots and preferences answer 403 (MCP `add_preference` too; only the owner retires);
- it never receives an API key: `/sync/files` leaves out `secrets/*.key` and the `vf-secrets` root, and any stored
  object holding a key is refused (key files are never packed with other files; `vf push` re-stores old packs that were);
- the styles' `kie.mjs` / `music.mjs` find no key file and go through `/sync/kie/api/v1/...` with the machine's access key
  (`~/.video-factory/kie.json`, written at session start); the Worker adds the factory's `KIE_API_KEY` secret and logs
  every paid call in `kie_calls` (who, when, model, project folder, prompt);
- every job records `created_by` and `brief` (MCP `acquire_gpu` requires `brief`; `vf stage --brief`).
- video timers: `vf timer start <job folder>` (any key, first mark wins) records when a video was started, else its first
  logged activity counts; it is finished when its last final render is done. `vf timers [--days N] [--by name]` (owner)
  lists every real video's start, finish and time taken per person (style samples/tests by title hidden unless --all; a
  video with no activity for 24 h is "stalled"); live page `<factory>/admin/usage/timers` (usage password, refreshes every 30 s).
The owner reads it all with `vf usage`, or live in the browser at `<factory>/admin/usage` (people with roles, machines and spend; every video with a cost
breakdown: render, pod steps and AI items from its job folder, Kie's own credit count at $0.005 a credit; spending tied
to no video is listed apart; its own password, owner only, not GitHub; the Worker keeps only
a PBKDF2 hash in secret USAGE_PASSWORD_HASH: to change it run `node -e` with pbkdf2Sync(pw, salt, 100000, 32, "sha256")
as "pbkdf2$100000$<salt hex>$<hash hex>" piped to `wrangler secret put USAGE_PASSWORD_HASH`, which also signs everyone out;
each person's videos, pod steps, briefs, GPU cost and AI generations, reloads every 5 min). Members (owner's team) keep the key files and call Kie directly.
