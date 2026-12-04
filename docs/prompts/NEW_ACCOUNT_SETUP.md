# Set up Video Factory in a new Claude account

Works on Windows 10/11 and any Mac (Apple Silicon or Intel), with any Claude account. The plain-language overview is
the project README.

**Who signs in how:** a team member uses the **personal install line** the owner sends (it carries their access
key; no GitHub account needed; owner creates it with `node scripts/vf.mjs access add "<name>"`). The owner signs in
with GitHub (Pala-LakshmanSai). A GitHub account with **Write** access also works (docs/SYNC.md).

Two parts, a few minutes each. After setup nothing needs re-pasting: preferences, instructions, styles, skills
and kits stay in sync on their own (docs/SYNC.md).

## Simplest and most reliable (2 steps)

1. Paste the install line yourself (it may ask for the computer password), sign in when asked, wait for "Done".
   Mac Terminal: `curl -fsSL https://video-factory.lakshmansai121.workers.dev/install | bash`
   Windows PowerShell: `irm https://video-factory.lakshmansai121.workers.dev/install.ps1 | iex`
   (team members: their personal line with `?key=vfk_...`). It installs and syncs everything, adds the Claude Code
   connector and proves the RunPod path once (about 1 cent). Re-running it is safe and only fills gaps.
2. Claude app → Code tab → open the `video-factory` folder in your home folder → Trust.
   Then say **"show me every style"**: a page opens with a short sample video of every style; pick one and say
   "make a <style> video".

claude.ai chats (optional): Settings → Connectors → Add custom connector, URL
`https://video-factory.lakshmansai121.workers.dev/mcp`, sign in. No Project instructions needed: the connector
itself tells Claude to load the live rules (project_brief) first.

## Minimal steps (4 + one check)

1. **Computer:** paste your install line in Terminal (Mac) or PowerShell (Windows) (part A below). It ends with "Done".
2. **Claude Code:** open the `~/video-factory` folder in Claude Code and say yes to "trust this folder".
3. **claude.ai connector:** Settings → Connectors → Add custom connector → name `Video Factory`, URL
   `https://video-factory.lakshmansai121.workers.dev/mcp`; sign in with your key (owner: GitHub).
4. **claude.ai Project:** new Project "Video Factory", connector on, and paste this as its instructions:

```
At the start of every chat, call the Video Factory tool project_brief and follow what it returns. Before planning or
writing anything for a style, call style_guide with that style id (skill styles too: doomsday, gta, aviation,
paper-style, fathom) and follow its doc and the owner's preferences. Save any lasting preference I state with
add_preference. Skill-style videos are rendered from Claude Code; here, write the script, story and shot list in
that style and track any job_id I paste with wait_job.
```

Check (two lines, once per machine):
- In Claude Code say **"check the RunPod path"**: it runs `node scripts/vf.mjs stage check` (one small pod job,
  about 1 cent, under 2 minutes) and must print `RunPod path OK from this machine.` with the pod's tool versions.
  This proves uploads, a pod, its tools (ffmpeg, whisper-cli, yt-dlp, uv, Chromium, python) and files coming back.
- In the Project ask "what are your rules for the fathom style?": it should quote the fathom doc and the owner's
  fathom preferences.

**Where the work runs (owner pref #124):** every compute stage of every style (voice timing, demucs, Kie and Suno
batches, keying, maps, test stills, sound mix, part renders, final renders) runs on RunPod through `vf stage` /
`vf footage`; this computer only orchestrates, so 10+ videos in one chat never slow it. Pods start in about 30 s;
up to 15 run at once and the rest queue. Machine choice, in order: CPU pods (32 then 16 vCPU) in India, Romania,
the rest of Europe, Japan, Australia, North America; then GPU pods (RTX 4090 first, at least 8 vCPU) in secure cloud,
then community cloud; never above $2/h. A pod that does not boot in 10 minutes is deleted and its data center
skipped (two replacements per job). The local tools the installer adds are never used for compute (owner pref #124):
a failed pod job is fixed and retried on RunPod.

---

## A. Computer (Claude Code, where videos, styles and skills are built): one command

**Windows:** Start → type `PowerShell` → open it, paste your personal line and press Enter:

```powershell
irm "https://video-factory.lakshmansai121.workers.dev/install.ps1?key=vfk_..." | iex
```

**Mac:** open **Terminal** and paste your personal line:

```bash
curl -fsSL "https://video-factory.lakshmansai121.workers.dev/install?key=vfk_..." | bash
```

(Owner: the same lines without `?key=...` sign in with GitHub instead.)

It installs every tool (Homebrew on Mac / winget on Windows, git, node, ffmpeg, yt-dlp, Python 3.12, uv, whisper,
Chrome, the `claude` command), saves the access key to `~/.video-factory/key`, downloads the project to
`~/video-factory`, syncs every skill, style kit and preference, installs dependencies and the voice and
transcription models, adds the Video Factory connector to Claude Code (signed in with the key), and checks every
skill. It asks for your computer password (Mac, first tool install only) and a Claude sign-in in the browser. It
ends with "Done", or a short "still to fix" list. Never hangs, and safe to run again at any time: a re-run takes
about 10 seconds and only fills gaps.

Then open Claude Code in `~/video-factory` (desktop app: Code tab, choose that folder) and say yes when it asks to
trust the folder; that turns on the automatic sync.

Prefer Claude to do it? Paste into Claude Code: `Run the Video Factory one-line installer for this computer (see
the project README), then fix anything it lists under "still to fix".`

---

## B. claude.ai (videos ordered by chat)

1. claude.ai → Settings → Connectors → **Add custom connector**: name `Video Factory`, URL
   `https://video-factory.lakshmansai121.workers.dev/mcp`. Connect; on the sign-in page paste your access key (the `vfk_...` part of your
   install line) under "Or paste your access key" (owner: sign in with GitHub).
   Optional: set its tools to **Always allow** so chats don't stop to ask.
2. Create a Project named **Video Factory**, turn the connector on, and paste the instructions from "Minimal steps"
   step 4 above (no knowledge files; everything else arrives live).

That's all. The connector also tells Claude to do this by itself, so even a plain chat with the connector on
follows the live rules. A Project made before 2026-11-18: replace its instructions with the step 4 text and delete
its old knowledge files.

Test: new chat in the Project, ask "which styles can you make?". It calls project_brief, then list_styles.
