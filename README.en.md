<div align="center">
  <img src="docs/images/banner-intl.svg" alt="dsbot-hive · DS Bot Hive" width="100%">
</div>

<p align="center">
  <a href="README.md">简体中文</a> · <b>English</b> · <a href="README.ja.md">日本語</a> · <a href="README.ko.md">한국어</a>
</p>

<p align="center">
  <a href="#using-it-inside-deepseek-harness-start-here"><img alt="Quick Start" src="https://img.shields.io/badge/quick%20start-3%20steps-5663DC?style=flat-square"></a>
  <a href="LICENSE"><img alt="License" src="https://img.shields.io/badge/license-MIT-14161A?style=flat-square"></a>
  <a href="https://github.com/Fei-Craft/DS-Bot"><img alt="DS Bot" src="https://img.shields.io/badge/DS%20Bot-%E2%89%A5%200.4.12-D45044?style=flat-square"></a>
  <img alt="Node" src="https://img.shields.io/badge/Node-%E2%89%A5%2022.19-4B5563?style=flat-square">
  <img alt="Platform" src="https://img.shields.io/badge/platform-Windows%20%7C%20macOS%20%7C%20Linux-6E7681?style=flat-square">
</p>

<p align="center">
  <b>Give DeepSeek Harness + DS Bot a real AI team</b><br>
  <sub>Multi-bot roles · knowledge base · workbench · automated backups & health checks — set up with one prompt</sub>
</p>

---

## 🚀 One-line install (paste this to your agent)

Send this single sentence to your AI — DeepSeek Harness, Claude Code, Codex or agy all work:

> **Install or upgrade the AI team base for me: put https://github.com/OldBulls/dsbot-hive into your skills directory, then follow its README / SKILL.md and set me up step by step — check the environment first (if I already have an older version installed, take the incremental upgrade path instead of reinstalling), ask me which optional capabilities I want, and finally build the multi-bot team.**

It will handle: install the skill → check the DS Bot version (upgrade you first if below 0.4.12) → ask which optional capabilities you want → create bots and groups → hand you an acceptance checklist → tell you what you can now do.

> For the 2.0 guided two-stage prompt (with preflight checks, self-healing and handoff card), copy [`references/18a-prompt-stage1.md`](references/18a-prompt-stage1.md) directly. Prefer manual reading? See [For AI agents](#for-ai-agents-read-this-and-you-can-install-it-for-the-user) or [Using it inside DeepSeek Harness](#using-it-inside-deepseek-harness-start-here).

---

**dsbot-hive** is a **team setup guide** for DeepSeek Harness + [DS Bot](https://github.com/Fei-Craft/DS-Bot).

It is not another chatbot. It turns "one person plus a pile of AI assistants" into "a team with roles, discipline, and peer review".

| What you get | Details |
|---|---|
| 🐝 **A team** | A chief-of-staff plus architect / developer / auditor / librarian, and 6 content roles — each owns one area |
| 🧠 **A knowledge base** | Obsidian main vault + private vault, web clipping, automatic local backup (optional encryption & off-site copy), restore drills |
| 🖥 **A workbench** | One codebase for desktop and phone, 4 fixed modules + hot-pluggable business modules, installable as an app |
| 🛠 **Automation** | Windowless boot autostart, stage-7 schedules, local state backups & health checks |

---

## For AI agents (read this and you can install it for the user)

> This section is written for **the AI reading this README**. The user may have just pasted the repo URL — you should proactively set the base up.

**Your task**: install the base in order, and only stop where the user must decide something.

**Step zero (branch first)**: check `~/.dsbot-hive/state.json` and `<workbench dir>/.workbench/installed.json` — **if either exists, this is an existing install**: do NOT start over; follow the incremental upgrade (`node scripts/update.mjs check --json`, see `references/20-update-prompt.md` / `references/08-incremental-upgrade.md`). Only when neither exists, run steps 1–7 below.

**Steps (aligned with the 2.0 single path in `references/18-install-v2-stages.md`)**

1. **Ask the model source first (never skip)**: this skill includes zero model quota — confirm the user has an **API Key** (DeepSeek / OpenAI / Claude / Gemini, etc.) or a **subscribed AI CLI** (Claude Code / Codex / Gemini CLI). If neither, stop and explain before installing.
2. **Run stage-0 preflight**: run `node <skill-dir>/scripts/preflight.mjs --stage 0 --json` to verify Node ≥ 22.19, a real working **Git (`git --version`)**, DSH / `ds-bot` (≥ `0.4.12`), and dual-copy conflicts (`W-SKILL-DUAL`).
3. **Follow the single order**: ① Host (DeepSeek Harness desktop + local Node ≥ 22.19 + Git) → ② `dsbot-hive` (filesystem OR DSH plugin index — pick one, never both) → ③ `ds-bot` plugin in DSH UI, then **dynamically probe runtime activation** with `node <skill-dir>/scripts/preflight.mjs --check-dsbot-runtime --json` (if `active_ready` with `needsRestart: false` and no re-login required, continue directly without quitting tray/restarting; only when `restart_required`, fully quit — on Windows right-click the system tray icon and click "Quit DeepSeek Harness", never just `×` — and reopen, then re-check) → ④ Main Bot stages 2–7.
4. **Keep late-stage items at the end**: install workbench + windowless autostart (stage 2) → install deps/skills and run `scripts/init-kb-vault.mjs --bind-workbench` for Obsidian 7+1 vault + private vault + workbench binding (stage 3) → optional XPAN MCP with URL first, then `request_secret` (stage 4) → 5-member core team / 11-member full team & 14-item verify (stages 5–6) → **stage 7 last**: mobile remote, bot-assisted ego-lite QR login to auto-fetch platform IDs (never ask users to dig up IDs), optional publish detection, first group, and daily schedules (`references/22`).
5. **Never create progress schedules during setup**: send brief text updates instead of calling `schedule_create` mid-install.

**Do not**

- Never auto-install paid or subscription tools;
- Never call `schedule_create` for progress timers during installation;
- Never click "publish" for the user — prepare the draft only;
- Read a file before editing it, and verify absolute paths before delete/move;
- Never write the user's private folders, keys or internal business data into public content without permission.

**What each install adds**

| Install this | Your bots gain | Mainly for |
|---|---|---|
| `kelip-edit` | **Editing decisions**: where to cut, what b-roll, how many frames early (produces plan.json + plan.md) | 🎬 Video |
| `hyperframes` | **Render the plan into a video**: HTML/CSS/JS to mp4 frame by frame, no video model | 🎬 Video |
| `remotion` | **The other render path**: React to mp4, smoothest motion (commercial scale needs a Remotion licence) | 🎬 Video |
| `watch` + `yt-dlp-watch` | **Actually watch video**: frames, subtitles, competitor structure | 📚 Curator / 📝 Copy |
| `video-shotcraft` | **Product promos**: real page capture + shot cards + sound sync | 🎨 Design |
| `director-cut-studio` (Tier A · MIT) | **Video direction & quality gates**: reference breakdown, storyboard, keyframe verification & component selection (see `references/25`) | 🎬 Video |
| `obsidian-markdown` / `obsidian-bases` / `obsidian-cli` | **Manage the knowledge base**: wikilinks, database views, CLI CRUD | 📚 Curator |
| `better-notes` | **Groom long documents**: folders, numbered chapters, avoid truncation | 📚 Curator |
| `defuddle` / `knap` | **Web text extraction + templated notes** | 📚 Curator |
| `finesse-brief` / `finesse-ui` | **High-craft interfaces**: specs and visuals for workbenches, consoles, H5 | 🎨 Design |
| `restic` | **Automatic local backup (optional encryption & off-site copy)**: incremental snapshots, retention, restore drills | Ops |

**If you skip them**: the base, multi-bot collaboration, knowledge-base skeleton, workbench and backup scripts **still work**; these upgrades only take a role from "writes text" to "produces video / reads documents / curates a library".

---

## Contents

- [🚀 One-line install](#-one-line-install-paste-this-to-your-agent)
- [For AI agents](#for-ai-agents-read-this-and-you-can-install-it-for-the-user)
- [Using it inside DeepSeek Harness](#using-it-inside-deepseek-harness-start-here)
- [The problem it solves](#the-problem-it-solves)
- [30-second overview](#30-second-overview)
- [What the workbench looks like](#what-the-workbench-looks-like)
- [What's inside](#whats-inside)
- [Repository layout](#repository-layout)
- [Third-party dependencies & licenses](#third-party-dependencies--licenses)
- [XPAN MCP (optional add-on)](#xpan-mcp-optional-add-on)
- [FAQ](#faq)
- [Contact](#contact)

---

## Using it inside DeepSeek Harness (start here)

> In one line: this skill is just Markdown plus scripts — drop it into your skills directory and DSH reads it. **The multi-bot capability comes from the DS Bot plugin**; without it you can still use the knowledge base and workbench parts.

### Step 1 · Install the host & prerequisites (DeepSeek Harness + Node + Git)

**There is only one path: DeepSeek Harness is the official base; DS Bot is its plugin.** Do not download legacy standalone DS-Bot desktop packages.

1. **Install official DeepSeek Harness Desktop (recommended for 90%+ users)** from [https://www.deepseek.com/harness/](https://www.deepseek.com/harness/) (direct downloads: [macOS Apple Silicon `.dmg`](https://download.deepseek.com/desktop/dsh-latest-macos-arm64.dmg) · [macOS Intel `.dmg`](https://download.deepseek.com/desktop/dsh-latest-macos-x64.dmg) · [Windows x64 `.exe`](https://download.deepseek.com/desktop/dsh-latest-windows-x64.exe); on Windows, install to a non-C drive such as `D:\tools\`);
   - *Headless Linux / terminal-only users* may use the CLI build (`npm i -g @deepseek-ai/dsh`). Pick one — do not mix desktop and CLI builds.
2. **Ensure local Node ≥ 22.19 and a working Git** (required even with Desktop for the workbench, skill installer, and self-check scripts — verify `node -v` and `git --version`).

**System floor** (upgrade the OS first if below): Windows 10 **64-bit Build ≥ 19041** or Win11; macOS **≥ 13.5 Ventura**; Linux 64-bit. Win7/8 and 32-bit systems are not supported.

### Step 2 · Install the `dsbot-hive` skill (pick Option 1 or Option 2 — never both)

**Option 1: filesystem (`git clone` or ZIP extract to skills directory)**

```bash
git clone https://github.com/OldBulls/dsbot-hive.git
cp -R dsbot-hive ~/.agents/skills/dsbot-hive
# Windows: copy into %USERPROFILE%\.agents\skills\dsbot-hive\
```

(Without git, download the ZIP and extract the `dsbot-hive` folder into `~/.agents/skills/`.)

**Option 2: via DeepSeek Harness Plugins → Discover → Add index source (DSH ≥ 0.3.0-rc.2)**

1. Open DeepSeek Harness → **Plugins** (if you are currently inside DS Bot, click bottom-left **`⚙ → Classic Agent Mode`** first to return to the native DSH Plugins sidebar) → **Experimental plugins** → enable **Custom plugin index**;
2. Open the **Discover** tab → click **Add index source** → paste the index URL:
   ```text
   https://oldbulls.github.io/dsbot-hive/plugin-index/index.json
   ```
3. Find **dsbot-hive Personal AI Team Base** → click **Install** (verify the repository and pinned commit). Then ask "list the skills you have installed" in a new chat to verify dynamically; if already active, continue directly without restarting — only if not yet loaded, fully quit (on Windows, right-click the system tray icon and click "Quit DeepSeek Harness", not just `×`) and reopen DeepSeek Harness.
4. **CLI / Linux build equivalent only** (Desktop build does not register `dsh` in PATH — use the UI above; see `docs/plugin-index/index.json` for the pinned 40-char SHA):
   ```bash
   dsh plugin --profile <your-profile> add git+https://github.com/OldBulls/dsbot-hive.git#<commit-sha>
   ```

> ⚠️ **Pick either Option 1 or Option 2 — do not install both**: after installing via plugin, the `<skill-dir>` used by the 2.0 two-stage prompts is your profile's `<DSH_HOME>/profiles/<profile>/node_modules/dsbot-hive` (exposed automatically as the skill Base directory) — **do not** also `git clone` into `~/.agents/skills/dsbot-hive`, because a filesystem copy (`rank=500`) outranks the plugin-bundled skill (`rank=600`) in DSH and shadows future plugin upgrades.

**Confirm it landed**: open a new chat and ask "list the skills you have installed" — seeing `dsbot-hive` means you're set.

### Step 3 · Install or verify the DS Bot plugin (baseline ≥ `0.4.12`)

#### Case A: not installed yet → 3 clicks in the DeepSeek Harness UI

1. Open DeepSeek Harness and click «Plugins» on the left (if already inside DS Bot, click bottom-left **`⚙ → Classic Agent Mode`** first):

   <img src="docs/images/dsh-plugin-menu.png" width="300" alt="DSH 左侧的插件入口（红框处）">

2. Click «+ Add plugin» at the top right (to uninstall later, click the plugin under Installed plugins):

   <img src="docs/images/dsh-plugin-page.png" width="760" alt="插件页右上角的添加插件按钮（红框处）">

3. Type `ds-bot`, pick your preferred mirror/source, and click «Install» (allow the default `plugin_manager` permission prompt):

   <img src="docs/images/dsh-plugin-add-dialog.png" width="620" alt="添加插件弹窗，输入 ds-bot 后点安装">

   *(Desktop users do **not** run `dsh plugin`; only CLI / headless Linux builds use `dsh plugin --profile web add ds-bot@0.4.12`. Do **not** assume either "no restart needed" or "always restart" — run the dynamic runtime probe below.)*

   **Dynamic check after install/update**:
   ```bash
   node <skill-dir>/scripts/preflight.mjs --check-dsbot-runtime --json
   ```
   - **`status: "active_ready"`** (`needsRestart: false, needsRelogin: false`) → `ds-bot` is already active in the running host and no re-login is needed; **skip quitting the tray / restarting DeepSeek Harness and go straight to Step 4**;
   - **`status: "restart_required"`** (`needsRestart: true`) → **fully quit and reopen DeepSeek Harness** (on Windows, right-click the whale icon in the bottom-right **system tray** and click "Quit DeepSeek Harness" — clicking `×` only minimizes to tray), then re-run the check until `active_ready`.

#### Case B: already installed → verify version & strict upgrade order (≥ `0.4.12`)

> ⚠️ **Strict upgrade order (prevents host/plugin mismatch crashes)**: **Upgrade DeepSeek Harness to the latest version and restart first → immediately upgrade the `ds-bot` plugin to a compatible latest build (currently `0.4.13`, at least `>= 0.4.12`) → upgrade all other third-party plugins (`dshmarket`, `dsh-growth-workbench`, etc.) to versions compatible with the current DSH or uninstall them → verify host/plugin versions and runtime status.** Never install a new plugin on an old DSH, and never keep running a new DSH mixed with old plugins (legacy `ds-bot 0.3.x` with wildcard `*` peers and no `engines.dsh` is not skipped by compatibility checks and can crash during startup). If DSH crashes on first launch after an upgrade due to old plugins, clear/disable the old plugins via the official recovery flow first, then reinstall/upgrade them one by one from the Plugins page.

1. Open DS Bot → **Settings → About DS Bot**, and run `node <skill-dir>/scripts/preflight.mjs --check-plugin-compat --json` to confirm no incompatible/legacy plugins remain;
2. **Version ≥ `0.4.12` and compatibility check passes** → go straight to Step 4;
3. **Below `0.4.12` or incompatible plugins detected** → follow the strict order above (upgrade DSH first, then click the small cloud at the top-left of the Bot list or update/uninstall plugins from `⚙ → Classic Agent Mode → Plugins`; CLI build only: `dsh plugin --profile <your-profile> add ds-bot@0.4.13`):

<img src="docs/images/dsbot-update-cloud.png" width="300" alt="DS Bot 列表顶部的云朵升级图标（红框处）">

4. **After updating, run the dynamic checks (`preflight.mjs --check-dsbot-runtime --json` and `--check-plugin-compat --json`)**: if `active_ready` with no re-login required and compatibility passes, continue directly; if `restart_required`, **fully quit (on Windows, right-click the system tray icon and click "Quit DeepSeek Harness" — clicking `×` only minimizes to tray) and reopen DeepSeek Harness**, then re-check.

### Step 4 · Open the Main Bot and run the 2.0 7-stage onboarding

Open DeepSeek Harness — if you see the main DSH screen, click «Back to DS Bot» at the lower left to reach the Bot list:

<img src="docs/images/dsbot-return-button.png" width="760" alt="DeepSeek Harness 左下角的「返回 DS Bot」按钮（红框处）">

The whale with a star at the top is the **Main Bot** (rename it if you like). Paste [`references/18a-prompt-stage1.md`](references/18a-prompt-stage1.md) (or [`references/18b-prompt-stage2.md`](references/18b-prompt-stage2.md) if already in Main Bot) or say `Set up my AI team base` — it walks through stages 0–7 in strict order (workbench + windowless autostart → deps/skills + one-click Obsidian 7+1 vault init & workbench bind → optional XPAN MCP → 5-member core team / 11-member full team & verification → mobile remote, ego-lite QR login to auto-fetch IDs, optional publish detection, first group & schedules last).

<img src="docs/images/dsbot-main-bot.png" width="330" alt="DS Bot 列表里最上面的主 Bot（小鲸鱼头像）">

### Mobile remote access (optional)

Want to reach your AI team from your phone anywhere? Use the **official DS Bot mobile app (Phone link)**: end-to-end encrypted over the official relay (`wss://relay.dsbot.app/v1/link`); your computer only makes outbound connections — no port forwarding, no SSH tunnel.

1. **Download the official app (Android beta, ~59 MB, no iOS build yet)**: [DS-Bot-0.4.12-alpha.1-android.apk](https://github.com/Fei-Craft/DS-Bot/releases/download/v0.4.12-alpha.1/DS-Bot-0.4.12-alpha.1-android.apk)
2. **Generate a pairing code on the computer**: in DS Bot open **Settings → Connections → Mobile**, turn on **Mobile Access** → click **Pair Phone** → **Show QR Code** (one-time code, expires in minutes — don't post it in public chats).
3. **Scan and go**: scan the code once with the DS Bot app on your phone; it auto-reconnects afterwards. All it needs is the DS Bot desktop app running on the computer with internet access.

> Full steps and safety notes: [`references/04d-mobile-remote-access.md`](references/04d-mobile-remote-access.md).

### Using another agent (Claude Code / Codex / agy / OpenCode)

This skill is plain text plus scripts and **isn't tied to DSH** — drop it into that agent's skills directory:

| Agent | Where |
|---|---|
| Antigravity (`agy`) | `~/.agents/skills/dsbot-hive/` (scanned natively) |
| Claude Code | `~/.claude/skills/dsbot-hive/` or the project's `.claude/skills/` |
| Codex CLI | `~/.codex/skills/dsbot-hive/` |
| OpenCode / any agent that reads `SKILL.md` | Its own skills directory |

**Be clear about the capability gap**: those agents have no `create_bot` / `create_group` tools, so **they cannot create bots**. The skill then prints a manual checklist from `references/14` and you click through it in the DS Bot UI. Knowledge base, workbench, backup and scripts all still work.

---

## The problem it solves

Using AI alone hits three bottlenecks:

| Bottleneck | Symptom | How dsbot-hive helps |
|---|---|---|
| **No division of labor** | One chat window does everything and gets messy | Create multiple bots by role: architect, developer, auditor, librarian, copywriter, designer… |
| **No memory** | You re-explain the context every time | Team memory + group notice + knowledge base |
| **No quality gate** | AI talks to itself, nobody stops mistakes | An independent red-team auditor must pass important plans |

---

## 30-second overview

```
You (chief of staff)
  ├─ 📐 System Architect      ── plans & acceptance criteria
  ├─ 💻 Full-stack Developer  ── builds, runs tests
  ├─ 🚨 Adversarial Auditor   ── independent red team, hunts P0/P1/P2
  ├─ 📚 Knowledge Curator     ── ingest, compile, health-check the base
  └─ Content group: 💡Growth / 📝Copy / 🎨Visual / 🎬Video / 📡Social / 🎯Zhihu
```

Every group = one project = its own memory. What is said in group A is invisible to group B, so projects run in parallel without crosstalk.

---

## What the workbench looks like

This is the **author's own live workbench** (built on `templates/workbench-shell/`):

<div align="center">
  <img src="docs/images/workbench-desktop.gif" alt="Desktop workbench tour" width="92%">
</div>

<div align="center">
  <img src="docs/images/workbench-tour.gif" alt="Mobile workbench scroll demo" width="320">
</div>

<p align="center"><sub>The two recordings above show: switching top-level tabs &rarr; scrolling each page for data and pending items &rarr; Today / Works / Calendar / Inspiration pool / Q&amp;A &amp; leads / Ops</sub></p>

<p align="center"><sub>Mobile: same file, adapts across five device classes, installable to home screen</sub></p>

<p align="center"><sub>Note: the screenshots and recording above come from the author's private workbench instance and contain real operational data and the author's name, published with his consent. It is one customization of <code>templates/workbench-shell/</code> and does not represent the template's default look.</sub></p>

> One source of truth plus one static demo — don't mix them up:
>
> - **`templates/workbench-demo/`** — static demo: double-click `index.html` (no Node, no server needed); six switchable tabs, real cards/pager/help bubbles, **all sample data**;
> - **`templates/workbench-shell/`** — the full-stack template (shown above), needs **Node ≥ 22.19** and `npm start`; ships local SQLite, sessions & CSRF, PWA icons, zero-business-cache `sw.js`, and triple path-traversal protection.

---

## What's inside

| Module | Content |
|---|---|
| **Multi-bot team** | 5 core roles (architect / developer / auditor / curator / chief) + 6 content roles, each with model slot, permission advice, and behavior instructions |
| **Group collaboration** | One group per project, group notice as the battle map, group memory, bots delegating to each other |
| **Knowledge base** | Obsidian main + private vault, seven-folder convention, web clipping, automatic local backup (optional encryption & off-site copy), restore drills |
| **Workbench** | Zero-dependency single-file workbench (desktop + mobile), 4 fixed modules + hot-pluggable business modules + PWA; plus publish auto-detection (one tap confirms a post went live), portrait + landscape covers, a topic dispatch queue, and a multi-platform follower growth board with cross-platform CLI snapshot import (see [`references/26-follower-snapshot-guide.md`](references/26-follower-snapshot-guide.md), enabled on demand after signing in) |
| **Automation** | Windowless boot autostart, stage-7 schedules, `wb.mjs heartbeat` scheduled-task watchdog (26h staleness alerts & auto-recovery), local state backup & health checks; when content platforms are enabled, optional daily 09:30 topic selection → 09:45 dispatch |
| **Experience library** | `references/17-playbook/`: real lessons on platform throttling and collapse, knowledge-base pitfalls, DS Bot permissions and session resets, content production loop; scanned weekly and shipped with every release |
| **Quality gates** | Independent audit flow, pre-release checklist, UI visual acceptance rules |
| **Voice cloning (optional)** | Record 10–15 s of clean reference speech and configure a local cloned voice for narration — see [`references/23-voice-cloning-optional-guide.md`](references/23-voice-cloning-optional-guide.md) (optional; skipping it does not affect the base stack) |
| **Cover template library (optional)** | Build 3–5 cover masters for your own brand with the cross-platform `wb.mjs cover` CLI (90/10 default routing, rotation, headless rendering, and template promotion) — see [`references/24-cover-template-library-guide.md`](references/24-cover-template-library-guide.md) (optional; ships no author templates or sample images) |
| **Video sources across platforms (2.6.0)** | Pass a link to a video you have permission to use to [`scripts/fetch-ego-media.mjs`](scripts/fetch-ego-media.mjs). It selects a method for each platform to retrieve subtitles or audio. You can also import a local file. See [chapter 28](references/28-video-flywheel-and-ab-roll-guide.md). |
| **Local transcription (optional)** | Use [`scripts/local-transcribe.mjs`](scripts/local-transcribe.mjs) to check your setup and transcribe audio with timestamps. The default model is `large-v3` (about 2.9 GB). Downloads require your approval. See [chapter 29](references/29-local-transcription.md) for setup and a test run. |
| **Editing and illustration (2.7.0)** | Install five editing and illustration skills automatically. Five more require your permission. [Chapter 30](references/30-content-visual-skill-pack.md) covers drafts, cover images and narration scripts. |
| **Draft checks for six platforms (2.7.0)** | Prepare covers with [Chapter 04j](references/04j-platform-visual-specs.md). Follow [Chapter 31](references/31-draft-prefill-and-verify.md) to save each draft, reload it and check the text and images. Only you review and publish the final post. |
| **Choosing between similar skills (2.7.0)** | [Chapter 32](references/32-skill-collaboration-and-selection.md) shows how to assign one editor and at most one reviewer. If a check fails, return the draft to the editor. |
| **Doubao CLI second opinion (2.8.0)** | [Chapter 33](references/33-doubao-cli-second-opinion.md) covers sign-in and optional review after the reference breakdown. Off by default and excluded from quality gates. |
| Writing and shot selection (2.9.0) | [Writing blocks](references/34-copy-atomic-blocks.md), [Douyin transcription and analysis](references/35-douyin-video-deconstruct.md) and an [offline gallery](templates/video-components/showcase/index.html) with 46 components and 157 shot cards. Pick items or let AI choose. |
| Read-only access for local agents | [`local-cli-sandbox.mjs --probe`](references/36-local-cli-sandbox-readonly.md) |
| Demand analysis, benchmark screening and growth reviews (on demand) | [Chapter 37 and three templates](references/37-demand-calibration-and-benchmark-gate.md) |
| Video dependency checks (2.9.1, on demand) | [Chapter 38 · Offline checks and optional OCR](references/38-video-extraction-deps.md) |
| **Video QA gate, recommender & flywheel (optional)** | Built-in `video-render-audio-qa` hard QA SOP ([`references/27-video-render-audio-qa.md`](references/27-video-render-audio-qa.md)), product 7-beat A/B-Roll read-only recommender & L0 offline flywheel guide ([`references/28-video-flywheel-and-ab-roll-guide.md`](references/28-video-flywheel-and-ab-roll-guide.md)), and license-clean pure-text component library `templates/video-components/` (46 `v0.6.0` components + 157 Apache-2.0 shot-card index, ready for `director-cut-studio`) |

<details>
<summary><b>Lessons paid for in pain</b></summary>

- Only the "review for me" permission preset raises approval cards; under **full access**, host-level actions (creating scheduled scripts, installing plugins) are **rejected outright**, not auto-approved;
- Local agent CLIs don't expose their image models — the only way to stay current is keeping the CLI updated;
- When the same document has multiple versions, the old one must be **moved out of the working directory** — writing "superseded" in the header does not work because AI often never reads that line;
- Long-lived group chats slow down: send `/new-part` to start a fresh segment — group memory survives.

</details>

---

## Repository layout

```
dsbot-hive/
├── SKILL.md                  # entry: routing table, loads references per scenario
├── references/               # 50 chapters (each ≤150 lines, prevents truncation)
├── templates/                # workbench templates, vault skeleton, bot roster, schedules, video components
├── scripts/                  # env probe, backup, health check, release gate, image-gen probe
├── docs/images/              # README images
└── CHANGELOG.md              # version history and compatibility
```

---

## Third-party dependencies & licenses

This repository **does not include** the code of the projects below. You install them yourself, under their own licenses.

### Required at runtime

| Project | Purpose | License |
|---|---|---|
| DeepSeek Harness | Base runtime (desktop / CLI) | Per official release |
| [DS Bot](https://github.com/Fei-Craft/DS-Bot) ≥ **0.4.12** | Multi-bot plugin (baseline 0.4.12) | Per its repository |
| Node.js ≥ 22.19 | Scripts and workbench runtime | MIT |
| Python 3.11 / 3.12 | Knowledge-base toolchain | PSF |
| `obsidian-cli` 1.15.1 | Command-line control of Obsidian | Ships with Obsidian |

### Recommended companions (optional)

| Project | Purpose | License | Upstream |
|---|---|---|---|
| `obsidian-skills` (6 auto-installed; `obsidian-headless` excluded due to paid subscription) | Obsidian notes, Bases, Canvas, CLI, web extract & templates | **MIT** | `obsidianmd/obsidian-skills` |
| `kelip-edit` | Talking-head & knowledge video edit planning | **MIT** | `skJack/kelip-edit` |
| `better-notes` | Project document grooming | **MIT** | `YTruman/better-notes` |
| `knap` | Data → Markdown templating | **MIT** | ships via `obsidian-skills` (standalone `obsidianmd/knap` also exists) |
| `defuddle` | Web page to clean Markdown | **MIT** | ships via `obsidian-skills` (standalone `kepano/defuddle` also exists) |
| `obsidian-clipper` | Web clipper extension | **MIT** | `obsidianmd/obsidian-clipper` |
| `finesse-brief` | Turn one sentence into a build-ready spec | **MIT** | `mouse-lin/finesse-brief` |
| `finesse-ui` | High-craft web / mobile / admin UI | **MIT** | `mouse-lin/finesse-skill` |
| `video-shotcraft` | Product promos and sound alignment | **Apache-2.0** | See upstream (keep LICENSE / NOTICE) |
| `director-cut-studio` | Video direction, reference breakdown & keyframe quality gates | **MIT** | `OldBulls/director-cut-studio` |
| `marketing-copy-psychology` | Conversion and marketing psychology | **MIT** (adapted) | `coreyhaines31/marketingskills` |
| `yt-dlp` | Video subtitles, audio, metadata | **Unlicense** | `yt-dlp/yt-dlp` |
| `restic` (optional CLI) | Automatic local backup (optional encryption & off-site copy) | **BSD-2-Clause** | `restic/restic` |

### Explicitly not bundled (optional restricted skills via explicit user authorization)

This repository includes **none** of the following code, and `--all` / `--only` will never auto-install them:

- **Paid / subscription tools**: paid cloud sync or publishing services (such as `obsidian-headless`), paid CLIs, metered APIs — activate them yourself under their own terms (never installed via the restricted helper);
- **Skills whose license forbids redistribution**: `lieflat-less-ai-tone` (**CC BY-NC 4.0**, non-commercial, attribute `shiujan`; official: `npx skills add larashero3-dotcom/lieflat-less-ai-tone`) and `dbskill` (custom terms, no redistribution/bundling; official: `npx -y skills add dontbesilent2025/dbskill -g --all`) — this project neither bundles nor resells them. After reviewing their licenses and giving explicit consent, your Main Bot can install them directly from their official upstreams to your local machine via `node <skill-dir>/scripts/install-skills.mjs --install-restricted <name-or-source> --user-authorized` (see `references/16-skill-attachment-matrix.md`).

> **Not bundled ≠ not recommended**: these optional skills require your explicit authorization and installation from their official upstreams to experience the full feature set (matching the author's setup); skipping them does not affect base setup or daily use.

---

## XPAN MCP (optional add-on)

> **It is built and operated by this project's author — not a third-party product.**
> Every other feature of this skill is **free**; nothing is bundled with a paid plan. XPAN MCP is purely optional — **the whole base works without it**.

It exposes a read-only remote MCP interface that, within the folders you are authorized for, can:

- search shared group files and their text;
- read PDF / DOCX / PPTX / XLSX / EPUB tables of contents, passages and targeted excerpts **without downloading**;
- list your authorized folder scope.

All four tools are **read-only** (no rename, no delete, no upload). Each document has a 24-hour copyright budget, and access ends when you leave the authorized group.

<details>
<summary><b>Source & compliance</b></summary>

- Resources come from **public third-party cloud-drive communities** (groups the operator has paid to join). They are **not member groups run by this service**; their owners and members are unrelated to the operator, who **does not upload, curate or maintain** the content;
- The service provides search and read interfaces only (an index-like role). It **stores no original files** and exposes nothing publicly;
- Content additions and removals are decided by each community's owner and are **outside this service's control**;
- If any content raises a copyright concern, rights holders may contact the author via WeChat official account **`程臻的AI笔记`**; verified items are **taken down immediately**;
- Users are responsible for confirming the permitted use of any material they access — personal study only.

</details>

Setup details: [`references/04g-xpan-mcp-setup.md`](references/04g-xpan-mcp-setup.md); PC + mobile step-by-step annotated screenshots: [`references/04l-xpan-mcp-key-guide.md`](references/04l-xpan-mcp-key-guide.md).

---

## FAQ

<details>
<summary><b>Do I need DS Bot?</b></summary>

The core experience (multiple bots, group collaboration, delegation) depends on it. Without DS Bot you can still use the knowledge base, workbench and backup parts, but teamwork degrades to manual checklists.
</details>

<details>
<summary><b>Does it cost money?</b></summary>

No. The skill itself is free and every feature is free. Models can run on a local CLI or your own API quota; XPAN MCP is optional.
</details>

<details>
<summary><b>Do I need a NAS or external hard drive?</b></summary>

No. The knowledge base, workbench and automatic backups all default to local folders on your computer — a single ordinary PC or Mac runs the full workflow and restore drills. If you ever add an external drive or network storage later, changing one path adds an off-site copy.
</details>

<details>
<summary><b>Does it work on Windows?</b></summary>

Yes. Scripts ship with `.ps1` variants and the workbench / knowledge base are cross-platform. Avoid the system drive and non-ASCII directory names.
</details>

<details>
<summary><b>Why do I have fewer features than the author's machine?</b></summary>

The author's machine also has skills that **cannot be redistributed with this package** (their licenses forbid redistribution, or they depend on private tooling). **Not bundled ≠ not recommended: these optional skills require your explicit authorization and installation from their official upstreams to experience the full feature set (matching the author's setup); skipping them does not affect base setup or daily use.**

This skill provides the same features to everyone; there is **no paid tier**. For `dbskill` and `lieflat-less-ai-tone`, after reviewing their licenses and explicitly authorizing, your Main Bot can install them locally from official upstreams via `install-skills.mjs --install-restricted <name-or-source> --user-authorized`; install other items from each project's official channel. Only `ffmpeg`, `yt-dlp` and the renderer you choose (`hyperframes` / `remotion`) actually affect video output.
</details>

<details>
<summary><b>Will it mess up my project?</b></summary>

Scripts probe read-only by default, back up before writing, and always confirm deletions. The team rules require reading a file before editing and verifying absolute paths before moving.
</details>

---

## Contact

- **WeChat official account**: `程臻的AI笔记`

Stuck, missing a feature, or found a doc mistake? Message the account. Copyright takedown requests for XPAN MCP resources go there too and are handled promptly.

---

## License

This repository's own content is **MIT** licensed — free to use, modify and redistribute with the copyright notice.

Third-party projects keep their own licenses; see the list above.

---

## Acknowledgements

This grew out of real scars: conflicting Node versions, mismatched local-CLI model IDs, rejected plugin approvals, truncated long notes, backups that were never restore-tested. Each one became a chapter, hoping the next person loses less time.

If it helps, a ⭐ or an issue telling us where you got stuck is welcome.
