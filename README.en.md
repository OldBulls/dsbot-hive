<div align="center">
  <img src="docs/images/banner-intl.svg" alt="dsbot-hive · DS Bot Hive" width="100%">
</div>

<p align="center">
  <a href="README.md">简体中文</a> · <b>English</b> · <a href="README.ja.md">日本語</a> · <a href="README.ko.md">한국어</a>
</p>

<p align="center">
  <a href="#hive-start"><img alt="Quick Start" src="https://img.shields.io/badge/Start-Install_or_upgrade-5663DC"></a>
  <a href="LICENSE"><img alt="License" src="https://img.shields.io/badge/license-MIT-14161A?style=flat-square"></a>
  <a href="https://github.com/Fei-Craft/DS-Bot"><img alt="DS Bot" src="https://img.shields.io/badge/DS%20Bot-%E2%89%A5%200.4.12-D45044?style=flat-square"></a>
  <img alt="Node" src="https://img.shields.io/badge/Node-%E2%89%A5%2022.19-4B5563?style=flat-square">
  <img alt="Platform" src="https://img.shields.io/badge/platform-Windows%20%7C%20macOS%20%7C%20Linux-6E7681?style=flat-square">
</p>

<p align="center">
  <b>Give DeepSeek Harness + DS Bot a real AI team</b><br>
  <sub>Team roles · knowledge base · workbench · verified restores</sub>
</p>

---
<a id="hive-start"></a>
## 🚀 One prompt to install, resume or upgrade

Send the whole paragraph below unchanged. Use it for setup, resuming, upgrading, repairing missing items at the current version or continuing in a new chat.

<!-- hive-entry -->
> Read the latest stable version and checksums from the official GitHub repository https://github.com/OldBulls/dsbot-hive and verify them yourself, then install, resume, upgrade or repair DS Bot Hive automatically. Keep my data, edits, removals and disabled items. Ask only for confirmation or authorization.

[SKILL.md](SKILL.md) · [20](references/20-update-prompt.md)

**The release workflow generates the version manifest and checksums in the official repository. The assistant reads and verifies them itself; if verification fails, installation stays unchanged.**

Already in the Main Bot? Continue there. Resend the same paragraph only after switching assistants or starting a new chat. To reach the Main Bot, select Return to DS Bot, then the starred bot at the top.

[For AI agents](#for-ai-agents-read-this-and-you-can-install-it-for-the-user) · [Using it inside DeepSeek Harness](#using-it-inside-deepseek-harness-start-here) · [18a](references/18a-prompt-stage1.md) · [18b](references/18b-prompt-stage2.md) · [20](references/20-update-prompt.md) · [Upgrades, repairs and verification](#hive-verify)

---

**dsbot-hive** is a **team setup guide** for DeepSeek Harness + [DS Bot](https://github.com/Fei-Craft/DS-Bot).

It is not another chatbot. It turns "one person plus a pile of AI assistants" into "a team with roles, discipline, and peer review".

| What you get | Details |
|---|---|
| 🐝 **A team** | A chief-of-staff plus architect / developer / auditor / librarian, and 6 content roles — each owns one area |
| 🧠 **A knowledge base** | Obsidian main vault + optional private vault, web clipping, on-demand local backup (optional encryption & off-site copy), restore drills |
| 🖥 **A workbench** | One codebase for desktop and phone, 4 fixed modules + hot-pluggable business modules, installable as an app |
| 🛠 **Automation** | Windowless boot autostart, stage-7 schedules, local state backups & health checks |

Local notes support manual search and writing. Separate works with the same title are kept apart. Retrying a delivery preserves personal edits. Automated collection, video analysis and engine job retries require separate setup and verification.

---

## For AI agents (read this and you can install it for the user)

> Read the version manifest and checksums from the official GitHub repository and verify them yourself before running any code. Stop without changes if verification fails.

Find the first missing step. The steps below are for the assistant. The learner only needs the [opening paragraph](#hive-start).

Read the version manifest and checksums from the official GitHub repository and verify them yourself before running any code. Stop without changes if verification fails. `node scripts/update.mjs flow --json` · [20](references/20-update-prompt.md) · macOS arm64 · Node 26.13.0 · Python 3.11 · /usr/bin/cc

**First installation**

1. **Ask the model source first (never skip)**: this skill includes zero model quota — confirm the user has an **API Key** (DeepSeek / OpenAI / Claude / Gemini, etc.) or a **subscribed AI CLI** (Claude Code / Codex / Gemini CLI). If neither, stop and explain before installing.
2. **Run stage-0 preflight**: run `node <skill-dir>/scripts/preflight.mjs --stage 0 --json` to verify Node ≥ 22.19, a real working **Git (`git --version`)**, DSH / `ds-bot` (≥ `0.4.12`), and dual-copy conflicts (`W-SKILL-DUAL`).
3. Read the version manifest and checksums from the official GitHub repository and verify them yourself before running any code. Stop without changes if verification fails.
4. Install the workbench at stage 2. At stage 3, check dependencies, add approved skills and vaults, and verify the connection. XPAN MCP at stage 4 is optional. Set up the team and verify each capability at stages 5–6. At stage 7, review groups, sign-ins, mobile access and schedules before enabling anything with consent.
5. **Never create progress schedules during setup**: send brief text updates instead of calling `schedule_create` mid-install.

**Do not**

- Never auto-install paid or subscription tools;
- Never call `schedule_create` for progress timers during installation;
- Never click "publish" for the user — prepare the draft only;
- Read a file before editing it, and verify absolute paths before delete/move;
- Never write the user's private folders, keys or internal business data into public content without permission.

**How to get each capability**

Inspect `node scripts/install-skills.mjs --list` first. With approval, `--all` installs tier A and checks bundled skills. Handle B/C separately under their licenses. [05](references/05-skills-and-plugins-catalog.md) · [16](references/16-skill-attachment-matrix.md)

| Skill or tool | Purpose and limits | Tier or guide |
|---|---|---|
| `zh-draft-polish` | Bundled. Use it as the sole rewriter of Chinese drafts, then check the result and read it for meaning. | [30](references/30-content-visual-skill-pack.md) |
| `copy-editing` · `baoyu-cover-image` · `baoyu-article-illustrator` · `baoyu-infographic` · `baoyu-xhs-images` | Editorial suggestions, covers, illustrations, infographics and sets. Verify image generation separately. | A |
| `obsidian-markdown` · `obsidian-bases` · `obsidian-cli` · `json-canvas` · `defuddle` · `knap` · `better-notes` | Organize notes, views, canvases and web text. Check the app and CLI separately. | A |
| `finesse-brief` · `finesse-ui` | Interface planning and design | A |
| `video-shotcraft` · `director-cut-studio` | Editing decisions, storyboards and shot review | A |
| `dbskill` | Authorize restricted skills by name. Review manually if absent. | B |
| `ego-browser` · `obsidian-clipper` · `remotion` · `hyperframes` | Configure browser, clipping and video tools separately. Check manually without ego-lite. | B/C |
| `ffmpeg` · `ffprobe` · `yt-dlp` · `restic` | Verify media tools and encrypted backups for the tasks you choose. | [38](references/38-video-extraction-deps.md) · [04c](references/04c-kb-tiers-and-cold-backup.md) |

---

## Contents

- [🚀 One prompt to install, resume or upgrade](#hive-start)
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

> Read the version manifest and checksums from the official GitHub repository and verify them yourself before running any code. Stop without changes if verification fails.

### Step 1 · Install the host & prerequisites (DeepSeek Harness + Node + Git)

For a team, use DeepSeek Harness with its DS Bot plugin. Check the source and version of existing installations first.

1. **Install official DeepSeek Harness Desktop (recommended for 90%+ users)** from [https://www.deepseek.com/harness/](https://www.deepseek.com/harness/) (direct downloads: [macOS Apple Silicon `.dmg`](https://download.deepseek.com/desktop/dsh-latest-macos-arm64.dmg) · [macOS Intel `.dmg`](https://download.deepseek.com/desktop/dsh-latest-macos-x64.dmg) · [Windows x64 `.exe`](https://download.deepseek.com/desktop/dsh-latest-windows-x64.exe); on Windows, install to a non-C drive such as `D:\tools\`);
   - *Headless Linux / terminal-only users* may use the CLI build (`npm i -g @deepseek-ai/dsh`). Pick one — do not mix desktop and CLI builds.
2. **Ensure local Node ≥ 22.19 and a working Git** (required even with Desktop for the workbench, skill installer, and self-check scripts — verify `node -v` and `git --version`).

You can start with local notes. Check the Python version (64-bit 3.11 or 3.12 recommended). Without the interpreter or version evidence, `runtime/python` stays pending and the upgrade cannot be marked complete.

Before resuming, compare the saved settings with the workbench binding. Keep the original main and custom private vault paths. Honor a previous decision to skip the private vault. Resolve conflicts before following [guide 18](references/18-install-v2-stages.md).

**System floor** (upgrade the OS first if below): Windows 10 **64-bit Build ≥ 19041** or Win11; macOS **≥ 13.5 Ventura**; Linux 64-bit. Win7/8 and 32-bit systems are not supported.

### 2 · Read the version manifest and checksums from the official GitHub repository and verify them yourself before running any code. Stop without changes if verification fails.

[20](references/20-update-prompt.md)

### Step 3 · Install or verify the DS Bot plugin (baseline ≥ `0.4.12`)

#### Case A: not installed yet → 3 clicks in the DeepSeek Harness UI

1. Open DeepSeek Harness and click «Plugins» on the left (if already inside DS Bot, click bottom-left **`⚙ → Classic Agent Mode`** first):

   <img src="docs/images/dsh-plugin-menu.png" width="300" alt="Illustration: during first-time installation, click «Plugins» on the left.">

2. Click «+ Add plugin» at the top right (to uninstall later, click the plugin under Installed plugins):

   <img src="docs/images/dsh-plugin-page.png" width="760" alt="Illustration: click «+ Add plugin» at the top right of the Plugins page.">

3. Type `ds-bot`, choose an install source available in your region (the image shows a regional example), and click «Install» (allow the default `plugin_manager` permission prompt):

   <img src="docs/images/dsh-plugin-add-dialog.png" width="620" alt="Illustration: type ds-bot, choose an install source available in your region (the image shows a regional example), then click «Install».">

   *(Desktop users do **not** run `dsh plugin`; only CLI / headless Linux builds use `dsh plugin --profile web add ds-bot@0.4.12`. Do **not** assume either "no restart needed" or "always restart" — run the dynamic runtime probe below.)*

   **Dynamic check after install/update**:
   ```bash
   node <skill-dir>/scripts/preflight.mjs --check-dsbot-runtime --json
   ```
   - **`status: "active_ready"`** (`needsRestart: false, needsRelogin: false`) → `ds-bot` is already active in the running host and no re-login is needed; **skip quitting the tray / restarting DeepSeek Harness and go straight to Step 4**;
   - **`status: "restart_required"`** (`needsRestart: true`) → **fully quit and reopen DeepSeek Harness** (on Windows, right-click the whale icon in the bottom-right **system tray** and click "Quit DeepSeek Harness" — clicking `×` only minimizes to tray), then re-run the check until `active_ready`.

#### Case B: already installed → verify version & strict upgrade order (≥ `0.4.12`)

> ⚠️ **Strict upgrade order (prevents host/plugin mismatch crashes)**: **Upgrade DeepSeek Harness to the latest version and restart first → immediately upgrade the `ds-bot` plugin to a compatible latest build (for example `0.4.13`, at least `>= 0.4.12`) → upgrade all other third-party plugins (`dshmarket`, `dsh-growth-workbench`, etc.) to versions compatible with the current DSH or uninstall them → verify host/plugin versions and runtime status.** Never install a new plugin on an old DSH, and never keep running a new DSH mixed with old plugins (legacy `ds-bot 0.3.x` with wildcard `*` peers and no `engines.dsh` is not skipped by compatibility checks and can crash during startup). If DSH crashes on first launch after an upgrade due to old plugins, clear/disable the old plugins via the official recovery flow first, then reinstall/upgrade them one by one from the Plugins page.

1. Open DS Bot → **Settings → About DS Bot**, and run `node <skill-dir>/scripts/preflight.mjs --check-plugin-compat --json` to confirm no incompatible/legacy plugins remain;
2. **Version ≥ `0.4.12` and compatibility check passes** → go straight to Step 4;
3. **Below `0.4.12` or incompatible plugins detected** → follow the strict order above (upgrade DSH first, then click the small cloud at the top-left of the Bot list or update/uninstall plugins from `⚙ → Classic Agent Mode → Plugins`; CLI build only: `dsh plugin --profile <your-profile> add ds-bot@0.4.13`):

<img src="docs/images/dsbot-update-cloud.png" width="300" alt="Illustration: when an upgrade is needed, upgrade and restart DeepSeek Harness first, then click the cloud at the top of the Bot list to upgrade ds-bot, then update the other plugins and check versions and runtime status.">

4. **After updating, run the dynamic checks (`preflight.mjs --check-dsbot-runtime --json` and `--check-plugin-compat --json`)**: if `active_ready` with no re-login required and compatibility passes, continue directly; if `restart_required`, **fully quit (on Windows, right-click the system tray icon and click "Quit DeepSeek Harness" — clicking `×` only minimizes to tray) and reopen DeepSeek Harness**, then re-check.

### Step 4 · Resume at the first unfinished step in the Main Bot

Stay in the Main Bot if already there. Use the buttons below only to switch.

<img src="docs/images/dsbot-return-button.png" width="760" alt="Illustration: when you need to switch, click «Return to DS Bot» at the bottom left.">

After switching, resend the [opening prompt](#hive-start) verbatim. Chapters 18a and 18b are checklists for the assistant.

Choose the Main Bot with a star at the top of the list. Its name is customizable; just look for the star.

<img src="docs/images/dsbot-main-bot.png" width="330" alt="Illustration: choose the Main Bot with a star at the top of the list. Its name is customizable; after switching, resend the opening prompt verbatim.">

### Mobile remote access (optional)

Want to reach your AI team from your phone anywhere? Use the **official DS Bot mobile app (Phone link)**: end-to-end encrypted over the official relay (`wss://relay.dsbot.app/v1/link`); your computer only makes outbound connections — no port forwarding, no SSH tunnel.

1. **Download the official app (Android beta, ~59 MB, no iOS build yet)**: [DS-Bot-0.4.12-alpha.1-android.apk](https://github.com/Fei-Craft/DS-Bot/releases/download/v0.4.12-alpha.1/DS-Bot-0.4.12-alpha.1-android.apk)
2. **Generate a pairing code on the computer**: in DS Bot open **Settings → Connections → Mobile**, turn on **Mobile Access** → click **Pair Phone** → **Show QR Code** (one-time code, expires in minutes — don't post it in public chats).
3. Scan the code with the DS Bot mobile app. Keep the computer online with DeepSeek Harness running and the DS Bot plugin active. Confirm that a reply arrives on the phone.

> Full steps and safety notes: [`references/04d-mobile-remote-access.md`](references/04d-mobile-remote-access.md).

### Using another agent (Claude Code / Codex / agy / OpenCode)

These are alternative discovery paths. Locate the existing copy first. Share one physical installation across clients. Do not add a filesystem copy alongside the plugin.

| Agent | Where |
|---|---|
| Antigravity (`agy`) | `~/.agents/skills/dsbot-hive/` (scanned natively) |
| Claude Code | `~/.claude/skills/dsbot-hive/` or the project's `.claude/skills/` |
| Codex CLI | `~/.codex/skills/dsbot-hive/` |
| OpenCode / any agent that reads `SKILL.md` | Its own skills directory |

Without team tools, follow [Chapter 14](references/14-team-bootstrap-execution.md) in DS Bot. If the assistant cannot operate the computer, it should guide one action at a time and wait for the result. Keep unverified teams and permissions pending.

<a id="hive-verify"></a>

### Upgrades, repairs and verification

1. Read the version manifest and checksums from the official GitHub repository and verify them yourself before running any code. Stop without changes if verification fails. `node scripts/update.mjs flow --json` · [20](references/20-update-prompt.md)
2. **Separate backups.** Back up outside each workbench before updating it. If writing fails, consult `recovery.json`. Stop and compare any later edits. Never replace the entire directory. Host state excludes separate vaults. Choose the scope in [04c](references/04c-kb-tiers-and-cold-backup.md), obtain separate consent for private notes, pause writes and verify a restore in a new directory.
3. **Verify each capability.** Check team permissions, live ports and health, note search, restored files and enabled jobs. Local vaults support manual use. Verify enhanced services separately. A skipped retry is not queued. A queued job is still pending. Rerun after updating. Completion requires exit code 0, `ok=true`, `completed=true` and `status=complete`. Report working, optional inactive, unverified and blocked items separately.

[08](references/08-incremental-upgrade.md) · [20](references/20-update-prompt.md)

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

<p align="center"><sub>The desktop tour covers Today, Works, Calendar, Inspiration, Q&amp;A and leads, and Operations. The mobile tour shows scrolling.</sub></p>
<p align="center"><sub>In the desktop tour, original examples replace third-party entries. Clipped text from those entries has been removed from the bottom edge. The retained operational data does not describe the examples.</sub></p>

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
| **Knowledge base** | Obsidian main + optional private vault, seven-folder convention, web clipping, on-demand local backup (optional encryption & off-site copy), restore drills |
| **Workbench** | Use the same workbench on desktop and mobile. After connecting accounts, optionally enable publication checks and [follower snapshots](references/26-follower-snapshot-guide.md). |
| **Automation** | Verify startup settings. Run `node bin/wb.mjs heartbeat check --json` from the workbench folder and compare heartbeats and alerts with enabled jobs. Check existing jobs and choose your own schedule using [Chapter 22](references/22-scheduled-task-templates.md). |
| **Experience library** | Check the official mirror and index during updates. Preserve personal notes. |
| Same-version repair and upgrades | [Upgrades, repairs and verification](#hive-verify) |
| **Quality gates** | Independent audit flow, pre-release checklist, UI visual acceptance rules |
| **Voice cloning (optional)** | Record 10–15 s of clean reference speech and configure a local cloned voice for narration — see [`references/23-voice-cloning-optional-guide.md`](references/23-voice-cloning-optional-guide.md) (optional; skipping it does not affect the base stack) |
| **Cover template library (optional)** | Build 3–5 cover masters for your own brand with the cross-platform `wb.mjs cover` CLI (90/10 default routing, rotation, headless rendering, and template promotion) — see [`references/24-cover-template-library-guide.md`](references/24-cover-template-library-guide.md) (optional; ships no author templates or sample images) |
| **Video sources across platforms (2.6.0)** | Pass a link to a video you have permission to use to [`scripts/fetch-ego-media.mjs`](scripts/fetch-ego-media.mjs). It selects a method for each platform to retrieve subtitles or audio. You can also import a local file. See [chapter 28](references/28-video-flywheel-and-ab-roll-guide.md). |
| **Local transcription (optional)** | Use [`scripts/local-transcribe.mjs`](scripts/local-transcribe.mjs) to check your setup and transcribe audio with timestamps. The default model is `large-v3` (about 2.9 GB). Downloads require your approval. See [chapter 29](references/29-local-transcription.md) for setup and a test run. |
| **Editing and illustration (2.7.0)** | Install five editing and illustration skills automatically. Five more require your permission. [Chapter 30](references/30-content-visual-skill-pack.md) covers drafts, cover images and narration scripts. |
| **Draft checks for six platforms (2.7.0)** | Prepare covers with [Chapter 04j](references/04j-platform-visual-specs.md). Follow [Chapter 31](references/31-draft-prefill-and-verify.md) to save each draft, reload it and check the text and images. Only you review and publish the final post. |
| **Choosing between similar skills (2.7.0)** | [Chapter 32](references/32-skill-collaboration-and-selection.md) shows how to assign one editor and at most one reviewer. If a check fails, return the draft to the editor. |
| **Doubao CLI second opinion (2.8.0)** | [Chapter 33](references/33-doubao-cli-second-opinion.md) covers sign-in and optional review after the reference breakdown. Off by default and excluded from quality gates. |
| Writing and shot selection (2.9.0 / 2.23.0) | [Writing blocks](references/34-copy-atomic-blocks.md), [Douyin transcription and analysis](references/35-douyin-video-deconstruct.md) and an [offline gallery](templates/video-components/showcase/index.html) with 55 components and 157 shot cards. Pick items or let AI choose. |
| Read-only access for local agents | [`local-cli-sandbox.mjs --probe`](references/36-local-cli-sandbox-readonly.md) |
| Demand analysis, benchmark screening and growth reviews (on demand) | [Chapter 37 and three templates](references/37-demand-calibration-and-benchmark-gate.md) |
| Video dependency checks (2.9.1, on demand) | [Chapter 38 · Offline checks and optional OCR](references/38-video-extraction-deps.md) |
| Chinese draft review (2.10.0) | [`zh-draft-polish`](references/30-content-visual-skill-pack.md) · One editor, automated comparison and a meaning check. Formatting preserves the text. |
| **Video QA gate, recommender & flywheel (optional)** | Built-in `video-render-audio-qa` hard QA SOP ([`references/27-video-render-audio-qa.md`](references/27-video-render-audio-qa.md)), product 7-beat A/B-Roll read-only recommender & L0 offline flywheel guide ([`references/28-video-flywheel-and-ab-roll-guide.md`](references/28-video-flywheel-and-ab-roll-guide.md)), and license-clean pure-text component library `templates/video-components/` (55 `v0.8.0` components: 42 MIT + 13 Apache-2.0, including 8 dual-engine primitives and one Remotion-only primitive + `remotion-adapter.mjs` + 157 Apache-2.0 shot-card index, ready for `director-cut-studio v0.7.2`) |
| **English ASR & bilingual subtitles (2.18.0, optional)** | MIT `faster-whisper` word-level English/mixed ASR ([`references/29-local-transcription.md`](references/29-local-transcription.md)) + zero-dependency deterministic bilingual splitting, multi-format export & cross-platform FFmpeg ASS burn-in ([`references/41-bilingual-subtitles.md`](references/41-bilingual-subtitles.md)) |
| **Motion references & 6-lib visual inspiration (2.20.0, bundled on demand)** | 6 curated motion-design reference sites with license traffic lights ([`references/42-motion-design-references.md`](references/42-motion-design-references.md)) + bundled MIT `visual-inspiration` six-library toolkit (`templates/visual-inspiration/`: original color/composition/typography/motion/camera/prompt derivation, per-asset rights gate & out-of-tree `node:sqlite` personal library, [`references/43-visual-inspiration.md`](references/43-visual-inspiration.md)) |
| **5-platform draft convergence & WeChat format/source gate (2.21.0)** | Default draft workflow narrowed to 5 platforms (Zhihu source-only with 7-day ban risk warning in [`references/04k-zhihu-anti-ai-rules.md`](references/04k-zhihu-anti-ai-rules.md)) + zero-dep MIT `wb.mjs wechat check\|source\|preflight` (12 format rules + bidirectional HTML/Markdown source-registry hash interlock, [`references/44-wechat-format-and-source-gate.md`](references/44-wechat-format-and-source-gate.md)) |
| **Jianying / CapCut plaintext draft export (2.22.0, optional)** | Zero-dependency MIT `scripts/draft-export.mjs` (`probe\|build\|validate`): forward-generates editable JianyingPro 12.0+ / CapCut plaintext draft bundles with microsecond timeline, zero-drift dual bilingual text tracks, self-contained `Resources/media/` copies & foreign-draft protection ([`references/45-jianying-draft-export.md`](references/45-jianying-draft-export.md)) |
| **[Video editing handoff](references/25-director-cut-studio.md) (2.22.2)** | Section 25 ends with two handoff tips and a revision example.  [Editing handbook](references/46-ai-edit-brief-handbook.md) (2.23.0) |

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
├── references/               # 58 chapters (each ≤150 lines, prevents truncation)
├── templates/                # workbench templates, vault skeleton, bot roster, schedules, video components
├── scripts/                  # env probe, backup, health check, release gate, image-gen probe
├── docs/images/              # README images
└── CHANGELOG.md              # version history and compatibility
```

---

## Third-party dependencies & licenses

This repository **does not include** the code of the projects below. You install them yourself, under their own licenses.

### Runtime requirements and optional tools

| Project | Purpose | License |
|---|---|---|
| DeepSeek Harness | Base runtime (desktop / CLI) | Per official release |
| [DS Bot](https://github.com/Fei-Craft/DS-Bot) ≥ **0.4.12** | Multi-bot plugin (baseline 0.4.12) | Per its repository |
| Node.js ≥ 22.19 | Scripts and workbench runtime | MIT |
| Git | `git --version` | GPL-2.0 |
| Python 3.11 / 3.12 | Required for full verification. Local OCR and transcription each need additional dependencies | PSF |
| Obsidian CLI | Optional, verify the command separately | Obsidian |

### Recommended companions (optional)

| Project | Purpose | License | Upstream |
|---|---|---|---|
| `obsidian-skills` (6 auto-installed; `obsidian-headless` excluded due to paid subscription) | Obsidian notes, Bases, Canvas, CLI, web extract & templates | **MIT** | `obsidianmd/obsidian-skills` |
| `kelip-edit` | Talking-head & knowledge video edit planning (auto-install from pinned upstream) | **MIT** | `skJack/kelip-edit` |
| `watch` | Video frames, captions and transcript (`skills/watch` of claude-video; auto-install from pinned upstream) | **MIT** | `bradautomates/claude-video` |
| `yt-dlp-watch` | yt-dlp captions, audio and metadata helper (bundled) | **MIT** | bundled `templates/yt-dlp-watch/` |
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
| `restic` (optional CLI) | On-demand local backup (optional encryption & off-site copy) | **BSD-2-Clause** | `restic/restic` |

### Explicitly not bundled (optional restricted skills via explicit user authorization)

This repository includes **none** of the following code, and `--all` / `--only` will never auto-install them:

- **Paid / subscription tools**: paid cloud sync or publishing services (such as `obsidian-headless`), paid CLIs, metered APIs — activate them yourself under their own terms (never installed via the restricted helper);
Review the license first. Install only the approved names from the official source. `node <skill-dir>/scripts/install-skills.mjs --install-restricted <name-or-source> --user-authorized` · [dbskill](references/16-skill-attachment-matrix.md)

> **Not bundled ≠ not recommended**: these optional skills require your explicit authorization and installation from their official upstreams to experience the full feature set (matching the author's setup); skipping them does not affect base setup or daily use.

---

## XPAN MCP (optional add-on)

> **It is built and operated by this project's author — not a third-party product.**
> XPAN MCP is optional. The base package requires no subscription. Check model and external service costs separately.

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

The base is free. Check charges before choosing models, subscriptions, metered calls or external services.
</details>

<details>
<summary><b>Do I need a NAS or external hard drive?</b></summary>

No. Use a protected local directory. A host backup covers host data only. Choose the vaults, progress file and workbench explicitly with `vault-backup.mjs` and verify a restore to a new folder. See [04c](references/04c-kb-tiers-and-cold-backup.md).
</details>

<details>
<summary><b>Does it work on Windows?</b></summary>

Yes. Run the same Node command in PowerShell and quote paths containing spaces.
</details>

<details>
<summary><b>Why do I have fewer features than the author's machine?</b></summary>

The author's machine also has skills that **cannot be redistributed with this package** (their licenses forbid redistribution, or they depend on private tooling). **Not bundled ≠ not recommended: these optional skills require your explicit authorization and installation from their official upstreams to experience the full feature set (matching the author's setup); skipping them does not affect base setup or daily use.**

This skill provides the same features to everyone; there is **no paid tier**. For `dbskill`, after reviewing its license and explicitly authorizing, your Main Bot can install it locally from its official upstream via `install-skills.mjs --install-restricted <name-or-source> --user-authorized`; install other items from each project's official channel. Only `ffmpeg`, `yt-dlp` and the renderer you choose (`hyperframes` / `remotion`) actually affect video output.
</details>

<details>
<summary><b>Will it mess up my project?</b></summary>

Start with the read-only preview. Approve writes only after checking targets, backups and conflicts. [Upgrades, repairs and verification](#hive-verify)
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


defuddle / knap / finesse-brief / finesse-ui / director-cut-studio — Locked, absent on a clean system. Only reverse-engineer-anything remains blocked for installation and mounting.

- watch — Auto-install from pinned upstream (MIT, v0.3.2 commit 03ceb42f); reviewed file allowlist covers only scripts/gemini.py and scripts/whisper.py
- yt-dlp-watch — Bundled in-house skill (MIT); verified offline then copied and linked
- kelip-edit — Auto-install from pinned upstream (MIT, commit 5e45fbb0, archive digest verified)
- reverse-engineer-anything — No redistribution license
