# 07 - Setup, accounts and keys (what a human must do by hand)

For an LLM taking over the Video Factory repo. Sources: `README.md`, `docs/SETUP.md`, `docs/SYNC.md`,
`docs/prompts/NEW_ACCOUNT_SETUP.md`, `docs/OPS_STATE.md`, `scripts/install.sh`, `scripts/install.ps1`,
`scripts/vf.mjs`, `control-plane/wrangler.jsonc`, `control-plane/.dev.vars.example`, `.github/workflows/*.yml`,
`.claude/settings.json`, the skills' `secrets/` folders (names only), live prefs (`node scripts/vf.mjs prefs --history`,
read 2026-12-10). **No secret values are in this file; never paste one into docs, commits or chat.**

---

## 0. The shape in one paragraph

A Cloudflare Worker (`control-plane/`, live at `https://video-factory.lakshmansai121.workers.dev`) is the brain: MCP
connector (`/mcp`), agent API for pods, RunPod pod selector, Google Drive upload broker, sync API (`/sync/*`) for
skills/kits/prefs, usage dashboard, installers (`/install`, `/install.ps1`, `/team`). It holds the RunPod, Drive,
Kie and alert keys as **Wrangler secrets**. RunPod pods run the renderer image (Docker Hub
`lakshmansai121/video-renderer`, pinned by digest in `wrangler.jsonc` `RENDERER_IMAGE`). People's machines get the
repo (git), the synced skills (`~/.claude/skills/<style>`), `style-kits/`, samples and big assets through `scripts/vf.mjs`.

---

## 1. Every account / service involved

| Service | What it is for | Who holds the account | Where the credential lives (NAME only) |
|---|---|---|---|
| **GitHub** (repo `Pala-LakshmanSai/video-factory`) | Code, CI, owner sign-in to connector/sync/admin | Owner (`ALLOWED_GITHUB_LOGIN` = `Pala-LakshmanSai`) | Owner: `gh auth login` token on the Mac. GitHub OAuth App client id/secret -> Worker secrets `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET`. Extra GitHub users for the connector -> Worker secret `MCP_USERS` (comma list of logins/emails) |
| **GitHub OAuth App** | Sign-in for `/mcp` and `/admin` | Owner (github.com/settings/applications) | Callbacks must be exactly `<CP_URL>/callback` and `<CP_URL>/callback/admin` (docs/SETUP.md "2") |
| **GitHub Actions secrets** | CI | Owner | `RUNPOD_API_KEY`, `DOCKERHUB_USERNAME`, `DOCKERHUB_TOKEN` (renderer push/qualify, runpod-registry), `VF_DOCS_TOKEN` (docs-sync publishes docs; Worker side = `DOCS_PUBLISH_TOKEN`), `VF_TEST_KEY` (windows-setup key-install CI job; deleted 2026-11-25 per OPS_STATE, so that job is skipped until recreated) |
| **Cloudflare (account lakshmansai121)** | Worker, D1 `video-factory` (binding `DB`), KV `OAUTH_KV`, crons | Owner | `npx wrangler login` on the owner's machine. Workers **Paid** plan since 2026-12-05 (free 100k req/day ran out, OPS_STATE) |
| **Cloudflare (owner's second account)** | R2 bucket `video-factory-files` for synced file bytes, footage bundles, stage returns, chunk cache | Owner | Worker secrets `R2_ENDPOINT`, `R2_KEY_ID`, `R2_SECRET` (token: Object Read & Write on that bucket only). Never on a PC |
| **Backblaze B2** (legacy) | Old file storage, left 2026-11-25 (1 GB/day download cap) | Owner | Worker secrets `B2_KEY_ID`, `B2_APP_KEY` (fallback only; "keep or delete") |
| **RunPod** | Every render and compute stage (pref #124) | Owner (account switched 2026-12-04 after balance hit -$0.002) | 4 places (docs/SETUP.md "Changing the RunPod key"): Worker secret `RUNPOD_API_KEY`; GitHub secret `RUNPOD_API_KEY`; synced file `secrets/runpod.key` (repo, git-ignored, sync root `vf-secrets`); `~/.runpod/config.toml` (written by `vf setup`). Also Worker secret `RUNPOD_REGISTRY_AUTH_ID` (id of the `vf-dockerhub` container-registry auth, made by the `runpod-registry` workflow) |
| **Docker Hub** | Private renderer image | Owner (user `lakshmansai121`) | GitHub secrets `DOCKERHUB_USERNAME`, `DOCKERHUB_TOKEN`; RunPod pull credential via `RUNPOD_REGISTRY_AUTH_ID`. Owner decision: stay on Docker Hub, not GHCR (OPS_STATE; 805f0b5 reverted a GHCR switch) |
| **Google Cloud + Drive** | Finished videos uploaded to Drive (OAuth `drive.file` scope) | Owner; Drive account must be **demo9gss** (pref #51), Cloud project `video-factory-drive-516410`, OAuth app "Video Factory", Desktop client, published "In production" (unverified) so the refresh token does not expire in 7 days | Worker secrets `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REFRESH_TOKEN`, `DRIVE_FOLDER_ID`. Local client file `scripts/client_secret.json` (git-ignored; do not open). Token minted with `python3 scripts/google_oauth.py auth`, checked with `... smoketest --refresh-token <TOKEN>`. OAuth consent branding links = Worker `/about`, `/privacy`, `/terms` (9e02739) |
| **Telegram** | Failure alerts from the Worker | Owner | Worker secrets `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID` |
| **Kie.ai** | AI stills (`nano-banana-2-1` only, 1K, prefs #65/#66), image-to-video (Seedance), **Suno music** (Kie's Suno API, `scripts/music.mjs`) | Owner (credit balance; top-ups by hand) | Worker secret `KIE_API_KEY` (serves VA machines through `/sync/kie`, every call logged in D1 `kie_calls`). Same key in every image skill's `secrets/kie.key` (synced to owner/members, never VAs; pref #134). Env fallback `KIE_API_KEY`. Rotate Worker secret and the synced files together (OPS_STATE) |
| **Suno** | Own music (pref #84) | Via Kie.ai only; no separate Suno account found in repo | none separate |
| **GrowFaceless** | Main footage search + clip downloads (prefs #197, #204) | Owner | File `secrets/growfaceless.key` in `~/.claude/skills/vf-source/` (also copies in `meidastouch/`, `the-ruling-room/`, and repo `secrets/growfaceless.key`); env `GFD_KEY` or `GROWFACELESS_KEY`. Job limit `vf-source/limits.json` `growfaceless_jobs`. How VA (read-only) machines get GrowFaceless access: **unclear** (VAs never receive `secrets/*.key`; no Worker proxy for it found) |
| **Pexels / Pixabay / Unsplash** | Capped stock fallback for generic beats (pref #197) | Owner | Files `<skill>/secrets/<name>.key` then `vf-source/secrets/<name>.key`, or env `PEXELS_KEY`, `PIXABAY_KEY`, `UNSPLASH_KEY`. Only `pexels.key` exists (added 2026-12-09); **no Pixabay or Unsplash key** yet. Missing key = silent 0 results |
| **YouTube (yt-dlp cookies)** | Un-blocks yt-dlp when YouTube says "not a bot" | A **throwaway** Google account | `vf-source/secrets/youtube-cookies.txt` (Netscape format); wonny looks for `wonny/secrets/youtube-cookies.txt` (missing per OPS_STATE 2026-12-05). Pods are bot-walled regardless: YouTube fetches run on the Mac |
| **Wikimedia Commons** | PD/CC0 photos and video | none (free) | `vf-source/secrets/contact.txt` or env `VF_CONTACT` = contact for Wikimedia's bot policy (without it originals 429) |
| **DVIDS, NASA (GIBS), Internet Archive, LoC, Openverse, NOAA** | PD footage/maps | none | none |
| **Anthropic / Claude** | claude.ai Projects + connector; Claude Code app and `claude` CLI (used by sealed `run_sealed.py` runs in gta/aviation/paper-style) | Each person | `claude auth login` (installer runs it). Weekly CLI limit makes sealed runs fail with `rate_limit` (OPS_STATE) |
| **Factory access keys** (`vfk_...`) | Team member / VA sign-in to sync, connector, Kie proxy, stage jobs | Owner issues them | Client: `~/.video-factory/key` (or env `VF_KEY`). Server: SHA-256 hash in D1 `access_keys`. Connector: `Authorization: Bearer` header in `~/.claude.json` (set by `vf setup` `connectMcp`) |
| **Usage dashboard password** | `/admin/usage`, `/admin/usage/timers` (owner only, not GitHub) | Owner | Worker secret `USAGE_PASSWORD_HASH` = `pbkdf2$100000$<salt hex>$<hash hex>` (docs/SYNC.md "VAs"); changing it signs everyone out |
| **Operator upload routes** | `POST /upload/input` (audio to Drive), `/upload/plan` (big plans), `/upload/package` | Owner | Worker secret `UPLOAD_TOKEN` (unset = routes off). Lost? `wrangler secret put UPLOAD_TOKEN` again (rotated 2026-12-05) |
| **Worker internal** | Cookie encryption for OAuth | Owner | Worker secret `COOKIE_ENCRYPTION_KEY` |
| Others seen in history | WeTransfer / Drive links (owner sends raw takes), Discord (deliveries to a teammate), Vagon (Windows test PC, 2026-12-01), Codex (independent reviewer; owner's RunPod console session lives in Codex's Chrome profile) | - | none in repo |

**Worker secrets, full list** (`wrangler.jsonc` `secrets.required` + names found in `control-plane/src`):
`GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET`, `COOKIE_ENCRYPTION_KEY`, `RUNPOD_API_KEY`, `RUNPOD_REGISTRY_AUTH_ID`,
`KIE_API_KEY`, `USAGE_PASSWORD_HASH`, `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REFRESH_TOKEN`,
`DRIVE_FOLDER_ID`, `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID`; optional: `R2_ENDPOINT`, `R2_KEY_ID`, `R2_SECRET`,
`B2_KEY_ID`, `B2_APP_KEY`, `UPLOAD_TOKEN`, `MCP_USERS`, `DOCS_PUBLISH_TOKEN`.
**Worker vars (not secret, in `wrangler.jsonc`):** `CP_URL`, `MCP_RESOURCE`, `RENDERER_IMAGE`, `ALLOWED_GITHUB_LOGIN`,
`OWNER_NAME`, `SYNC_REPO`, `B2_BUCKET`, `B2_ENDPOINT`, and the gates `ADMISSION_ENABLED="1"`, `ACQUIRE_ENABLED="1"`,
`FAULTS_ENABLED="0"`, `DEV_ROUTES="0"`, `BENCH_ENABLED="0"`. Bindings: KV `OAUTH_KV`, D1 `DB` (`video-factory`).
Crons: `* * * * *`, `*/5 * * * *`, `0 3 * * SUN` (the Cloudflare account has used all 5 free cron triggers: add work to an existing cron).
Local dev: copy `control-plane/.dev.vars.example` to `.dev.vars` (same names, `DEV_ROUTES=1`).

**Files under `secrets/` (names only, never open them):** repo `secrets/runpod.key`, `secrets/growfaceless.key`;
skills: `kie.key` in ~22 image skills, `growfaceless.key` (vf-source, meidastouch, the-ruling-room), `pexels.key`,
`youtube-cookies.txt`, `contact.txt` (vf-source). Rule (`scripts/vf.mjs` `secretFile`, Worker `src/usage.ts`): root
`vf-secrets` and any `secrets/*.key` are key files: synced to owner/member keys, stripped for read-only keys, never packed with other files.

---

## 2. Roles and how each signs in

| Role | Created by | Signs in with | Can |
|---|---|---|---|
| Owner | - | GitHub (`gh auth login`, OAuth on connector) or an owner access key (`vf access add "<name>" --owner`, 19e6461) | Everything: retire prefs, publish docs, gc storage, manage keys, deploy, git push |
| Team member | `node scripts/vf.mjs access add "<name>"` | Personal key in their install line | Videos, add prefs, edit/add skills (only `~/.claude/skills/<dir>` roots), receives API key files. Cannot retire prefs, publish docs, delete roots, gc. No git push (installer clones read-only; local commits rebased or parked on `vf-local-<time>`) |
| VA (read-only) | `node scripts/vf.mjs access add "<name>" --read-only` | Personal key | Pull every style, make videos, pod stages, renders. Commits/roots/prefs answer 403; never receives `secrets/*.key`; Kie goes through `/sync/kie` with their key (logged) |
| Extra GitHub user (alternative) | Owner adds Write collaborator + login/email in Worker secret `MCP_USERS` | GitHub | Like a member |

Pref #133: **before giving an install line or key, ask (AskUserQuestion) whether it is for a VA or for the owner/a team member.**
`vf access list` shows keys and roles; `vf access remove "<name>"` revokes at once. One key per name; `add` again replaces it
(and `vf setup` re-writes the connector header so the old key is not kept). The install line contains the key (shell
history, Worker logs): revoke if leaked (OPS_STATE "Known, accepted").

---

## 3. OWNER-ONLY steps (one-time infrastructure; most already done)

Status per docs/SETUP.md / OPS_STATE: all of the below are done as of 2026-12-10. Re-do only when rotating or moving accounts.

1. **Cloudflare**: `cd control-plane && npx wrangler login`. Deploy order for any control-plane change:
   `npx wrangler d1 migrations apply video-factory --remote && npx wrangler deploy` (migrations first; keep migrations
   additive so `docs/ROLLBACK.md` stable-v1 still runs). Never deploy with `ADMISSION_ENABLED` off unless asked.
2. **GitHub OAuth App** with the two callback URLs; put client id/secret as Worker secrets.
3. **Secrets in one go** (docs/SETUP.md "3"):
   `for s in RUNPOD_API_KEY RUNPOD_REGISTRY_AUTH_ID GOOGLE_CLIENT_ID GOOGLE_CLIENT_SECRET GOOGLE_REFRESH_TOKEN DRIVE_FOLDER_ID TELEGRAM_BOT_TOKEN TELEGRAM_CHAT_ID; do npx wrangler secret put $s; done`
   plus `KIE_API_KEY`, `USAGE_PASSWORD_HASH`, `R2_ENDPOINT`/`R2_KEY_ID`/`R2_SECRET`, `UPLOAD_TOKEN`, `COOKIE_ENCRYPTION_KEY`.
4. **Google Drive token**: Cloud project with Drive API, consent screen In production, scope `drive.file`, OAuth client
   type Desktop; save JSON as `scripts/client_secret.json`; `pip3 install google-auth-oauthlib requests`;
   `python3 scripts/google_oauth.py auth`; `python3 scripts/google_oauth.py smoketest --refresh-token <TOKEN>` (all PASS);
   put `GOOGLE_REFRESH_TOKEN` and `DRIVE_FOLDER_ID`. Must be the demo9gss Drive (pref #51). If uploads fail `drive_auth`, redo `auth`.
5. **Docker Hub + renderer image**: GitHub secrets `DOCKERHUB_USERNAME`, `DOCKERHUB_TOKEN`. Renderer CI (`renderer.yml`)
   builds, smoke-tests, pushes that exact image; `gh workflow run qualify-image.yml -f digest=sha256:...` qualifies it;
   then pin: `PINNED` in `.github/workflows/renderer.yml` and `RENDERER_IMAGE` in `control-plane/wrangler.jsonc`, commit
   "Pin renderer image ... [skip ci]", `npx wrangler deploy` (handover 2026-12-09; example commit 78f816c). CI checks Worker pin == PINNED.
6. **RunPod key change / new account** (4 places, see table) + run `gh workflow run runpod-registry.yml`, put the printed
   id in `RUNPOD_REGISTRY_AUTH_ID`. Without it every pod create fails. Add funds when jobs fail `no_funds` (b3ebbdd).
7. **R2**: bucket `video-factory-files` on the second Cloudflare account; token Object Read & Write on that bucket.
   `vf migrate-storage` (once), `vf gc [--days 30] --yes` now and then. Big shared assets: `vf assets publish <whisper-model|sound-library|voice-models>` (re-publish after changing the sound library).
8. **Docs to claude.ai**: CI `docs-sync.yml` on push to main (`VF_DOCS_TOKEN`); manual `node scripts/vf.mjs docs publish`
   (also publishes the installers served at `/install`, `/install.ps1`, and `/team`).
9. **Usage password**: compute the PBKDF2 string with `node -e` (`pbkdf2Sync(pw, salt, 100000, 32, "sha256")`) and pipe to
   `wrangler secret put USAGE_PASSWORD_HASH`.
10. **Kie / GrowFaceless / Pexels keys**: obtain from each provider's dashboard (exact page **unclear** in repo), write to the
   skill's `secrets/<name>.key`, let the Stop hook push (or `vf push`). Kie also as Worker `KIE_API_KEY`.
11. **claude.ai connector** (owner): Settings -> Connectors -> Add custom connector, URL `<CP_URL>/mcp`, sign in with GitHub.
12. **Paid switches** (owner approval only): `ADMISSION_ENABLED`, `BENCH_ENABLED`, `FAULTS_ENABLED` (Phase 9 drills,
    `scripts/drill.ts`), `DEV_ROUTES`. Spending rule: pref #116 (no approval under $15/video without AI footage, $30 with).

---

## 4. TEAM MEMBER / VA steps (per new machine)

Owner first: `node scripts/vf.mjs access add "<name>"` (or `--read-only` for a VA) -> prints a ready-to-send message with
the personal Windows and Mac lines and connector steps (3 steps max, pref #31). Send privately.

1. **Install line** (paste yourself; may ask for the computer password):
   - Mac: `curl -fsSL "https://video-factory.lakshmansai121.workers.dev/install?key=vfk_..." | bash`
   - Windows PowerShell: `irm "https://video-factory.lakshmansai121.workers.dev/install.ps1?key=vfk_..." | iex`
   - Owner: same lines without `?key=` (GitHub sign-in through `gh auth login --web`).
2. **What the installer does** (`scripts/install.sh` / `install.ps1`): validates key `^vfk_[A-Za-z0-9]{32}$`, saves it
   to `~/.video-factory/key` (mode 600); Homebrew + CLT (Mac) / winget (Windows; per-user then uv standalone Python
   fallback for error 1603); tools git, node >= 22.18, ffmpeg, yt-dlp, python 3.12, uv, whisper-cpp, Chrome (gh only
   without a key); folder picker for the project location (pref #141, remembered in `~/.video-factory/`); clones the
   repo (public clone with a key, `gh repo clone` for the owner); installs the Claude app and `claude` CLI and runs
   `claude auth login` (browser); then `node scripts/vf.mjs setup`.
3. **`vf setup`**: pulls synced roots, `npm ci` (repo, control-plane, every skill engine), Playwright headless shell,
   whisper model / sound library / Kokoro voice models from R2 (8 parallel, sha256) with original-source fallback,
   paper-style audio venv, `~/.runpod/config.toml` from synced `secrets/runpod.key` (members/owner only), user-level
   job-folder hooks in `~/.claude/settings.json` -> `~/.video-factory/hook.mjs`, adds the `video-factory` MCP server
   to Claude Code (user scope, Bearer key header), each skill's `scripts/check_setup.py`, then once per machine a RunPod
   check (`vf stage check`, ~1 cent) that writes `~/.video-factory/runpod-ok`. Ends "setup complete" or "still to fix".
   Re-running is safe (~10 s).
4. **Claude app -> Code tab -> open the project folder -> Trust** (turns on `.claude/settings.json` hooks:
   SessionStart `vf hook session-start`, UserPromptSubmit `hook prompt`, PostToolUse `hook beat`, Stop `hook stop`).
5. **claude.ai (optional)**: Settings -> Connectors -> Add custom connector `<CP_URL>/mcp`, paste the `vfk_...` key under
   "Or paste your access key". Project instruction (one line): "At the start of every chat, call the Video Factory tool
   project_brief and follow what it returns."
6. **Then say "show me every style"** (`node scripts/vf.mjs samples`).

Optional per-person: YouTube cookies file for yt-dlp (throwaway account). Never needed: RunPod/Drive/Telegram keys.

---

## 5. Verify setup

| Check | Expect |
|---|---|
| `node scripts/vf.mjs setup` | `setup complete: everything checks out` |
| `node scripts/vf.mjs stage check` | `RunPod path OK from this machine.`, GPU name, whisper backend CUDA (image d06d4a99+) |
| `node scripts/vf.mjs status` | no pending conflicts; tracked roots listed |
| `node scripts/vf.mjs prefs` | live preferences print (SessionStart hook shows them too) |
| `claude mcp get video-factory` | present; key header if a member |
| Session-start line | says if the machine is read-only (VA) or cannot push git |
| claude.ai: "which styles can you make?" | calls `project_brief` then `list_styles` |
| claude.ai: "what are your rules for the fathom style?" | quotes the fathom doc and prefs |
| Owner: `<CP_URL>/admin/status`, `<CP_URL>/admin/usage` | status page / dashboard (usage password) |
| Owner: `node scripts/vf.mjs access list`, `vf usage`, `vf timers` | keys with roles; per-person videos/cost; timers |

If something fails: paste the same install line again, or in Claude Code: "Setup is not working: run
`node scripts/vf.mjs setup` and fix what it lists." Sync log: `.vf/local/sync.log`; conflicts: `vf resolve <root:path> --keep local|remote`.

---

## Gaps / unclear
- Exact provider pages for Kie.ai, GrowFaceless, Pexels keys: not documented in the repo.
- GrowFaceless on VA machines: no proxy found; VAs do not receive key files. Unclear whether VA sourcing works.
- Purpose of repo-level `secrets/growfaceless.key` (vs the skill copies): unclear.
- `VF_TEST_KEY` / CI key-install job: deleted 2026-11-25; no record of re-creation.
- Backblaze account/secrets: unused, deletion not recorded.
- CLAUDE.md still says good-steward excerpts are "channel-credited on screen" (pref #123), but pref #203 (2026-12-09)
  forbids all on-screen credits and "overrides every earlier preference that asks for a credit". Follow #203; flag to the owner.
