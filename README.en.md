> One source of truth plus one static demo — don't mix them up:
>
> - **`templates/workbench-demo/`** — static demo: double-click `index.html` (no Node, no server needed); six switchable tabs, real cards/pager/help bubbles, **all sample data**;
> - **`templates/workbench-shell/`** — the full-stack template (shown above), needs **Node ≥ 22.19** and `npm start`; ships local SQLite, sessions & CSRF, PWA icons, zero-business-cache `sw.js`, and triple path-traversal protection.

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

> **Install the AI team base for me: put https://github.com/OldBulls/dsbot-hive into your skills directory, then follow its README and set me up step by step — check the environment first, ask me which optional capabilities I want, and finally build the multi-bot team.**

It will handle: install the skill → check the DS Bot version (upgrade you first if below 0.4.12) → ask which optional capabilities you want → create bots and groups → hand you an acceptance checklist → tell you what you can now do.

> Prefer not to use the one-liner? See [For AI agents](#for-ai-agents-read-this-and-you-can-install-it-for-the-user) (the execution manual written for agents) or [Using it inside DeepSeek Harness](#using-it-inside-deepseek-harness-start-here) (manual steps).

---

**dsbot-hive** is a **team setup guide** for DeepSeek Harness + [DS Bot](https://github.com/Fei-Craft/DS-Bot).

It is not another chatbot. It turns "one person plus a pile of AI assistants" into "a team with roles, discipline, and peer review".

| What you get | Details |
|---|---|
| 🐝 **A team** | A chief-of-staff plus architect / developer / auditor / librarian, and 6 content roles — each owns one area |
| 🧠 **A knowledge base** | Obsidian main vault + private vault, web clipping, encrypted cold backup, restore drills |
| 🖥 **A workbench** | One codebase for desktop and phone, 4 fixed modules + hot-pluggable business modules, installable as an app |
| 🛠 **Automation** | Boot autostart, schedules, state backups, health checks, weekly upstream version review |

---

## For AI agents (read this and you can install it for the user)

> This section is written for **the AI reading this README**. The user may have just pasted the repo URL — you should proactively set the base up.

**Your task**: install the base in order, and only stop where the user must decide something.

**Steps**

1. **Probe**: which agent is the user in (DSH / Claude Code / Codex / agy / OpenCode), where its skills directory is, and whether DS Bot is installed.
2. **Install this skill**: `git clone` into the skills directory, or extract the ZIP there — paths in "Using it inside DeepSeek Harness" below.
3. **Check the DS Bot version**: below `0.4.12`? upgrade first (this skill does not support older builds); after upgrading the plugin build you **must restart** `dsh web`.
4. **Ask about optional capabilities**: summarize the table below to the user and **install only what they approve** — never install everything at once.
5. **Verify**: have the user open a new chat and say "Set up my AI team base" — if it starts checking the environment, you're connected.
6. **Tell the user at the end**: how many bots they now have, what each one does, and what to say next.

**Do not**

- Never auto-install paid or subscription tools;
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
| `obsidian-markdown` / `obsidian-bases` / `obsidian-cli` | **Manage the knowledge base**: wikilinks, database views, CLI CRUD | 📚 Curator |
| `better-notes` | **Groom long documents**: folders, numbered chapters, avoid truncation | 📚 Curator |
| `defuddle` / `knap` | **Web text extraction + templated notes** | 📚 Curator |
| `finesse-brief` / `finesse-ui` | **High-craft interfaces**: specs and visuals for workbenches, consoles, H5 | 🎨 Design |
| `restic` | **Encrypted cold backup**: incremental snapshots, retention, restore drills | Ops |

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

### Step 1 · Install the skill (30 seconds)

**Option 1: command line**

```bash
git clone https://github.com/OldBulls/dsbot-hive.git
cp -R dsbot-hive ~/.agents/skills/dsbot-hive
```

**Option 2: no git**

Download the ZIP, extract it, and put the whole `dsbot-hive` folder into `~/.agents/skills/` (on Windows: `%USERPROFILE%\.agents\skills\`).

**Option 3: confirm it landed**

Open a new chat and ask "list the skills you have installed" — seeing `dsbot-hive` means you're set.

### Step 2 · Do you already have the DS Bot plugin?

Two cases, pick yours:

#### Case A: already installed → check the version, upgrade if below 0.4.12

1. Open DS Bot → **Settings → About** and read the version;
2. **Below `0.4.12`? upgrade first** — this skill targets 0.4.12 and **does not support older versions**:
   - **Desktop build**: check for updates in Settings, or download the new package from [Releases](https://github.com/Fei-Craft/DS-Bot/releases) and install over it;
   - **Plugin build**: `dsh plugin --profile <your-profile> add ds-bot@0.4.12`;
3. **After upgrading the plugin build you must restart `dsh web`**, otherwise the old process keeps running:
   ```bash
   launchctl kickstart -k gui/$(id -u)/com.chengzhen.dsh-web   # macOS
   ```
   On other systems, restart it the way your service manager does.

#### Case B: not installed yet → install DS Bot first, then come back

Two routes — pick by whether you want a terminal:

| Route | For whom | How |
|---|---|---|
| **A · Desktop installer (recommended, ~90%)** | Don't want a terminal | Download your platform's package from [Releases](https://github.com/Fei-Craft/DS-Bot/releases) — **runtime included, no Node needed** |
| **B · CLI + plugin** | Already develop with DSH | Node ≥ 22.19 + pnpm, then `dsh plugin --profile <your-profile> add ds-bot` |

**Which route A package to download** (the official DS Bot desktop build — Electron, bundled runtime; we only adapt and guide):

| Your machine | Download |
|---|---|
| Windows 10/11 (64-bit) | `DS-Bot-x.y.z-win-x64.exe`, double-click to install |
| macOS · Apple silicon (M series) | `DS-Bot-x.y.z-mac-arm64.zip` |
| macOS · Intel | `DS-Bot-x.y.z-mac-x64.zip` |
| Linux (generic) | `DS-Bot-x.y.z-linux-x86_64.AppImage` |
| Linux (Debian / Ubuntu) | `DS-Bot-x.y.z-linux-amd64.deb` |
| Android (optional, for remote) | `DS-Bot-x.y.z-android.apk` |

**System floor** (upgrade the OS first if below): Windows 10 **64-bit Build ≥ 19041** or Win11; macOS **≥ 13.5 Ventura**; Linux 64-bit. Win7/8 and 32-bit systems are not supported.

### Step 3 · Start it and verify

- **Desktop build**: double-click the app and wait for the main window;
- **Plugin build**: after restart, open `http://127.0.0.1:3100`.

Then open a new chat and say:

```
Set up my AI team base
```

If it starts checking the environment and asks whether you're on route A or B, you're connected. It then follows [`references/14-team-bootstrap-execution.md`](references/14-team-bootstrap-execution.md) to set up bots, groups, directories and the group notice.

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
  ├─ 🚨 Adversarial Auditor   ── independent red team, hunts P0/P1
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

<p align="center"><sub>Mobile: same file, adapts across five device classes, installable to home screen</sub></p>

<p align="center"><sub>Note: the screenshots and recording above come from the author's private workbench instance and contain real operational data and the author's name, published with his consent. It is one customization of <code>templates/workbench-shell/</code> and does not represent the template's default look.</sub></p>

> One source of truth plus one static demo — don't mix them up:
>
> - **`templates/workbench-demo/`** — static demo: double-click `index.html` (no Node, no server needed); six switchable tabs, real cards/pager/help bubbles, **all sample data**;
> - **`templates/workbench-shell/`** — the full-stack template (shown above), needs **Node ≥ 22.19** and `npm start`; ships local SQLite, sessions & CSRF, PWA icons, zero-business-cache `sw.js`, and triple path-traversal protection.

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

> **Install the AI team base for me: put https://github.com/OldBulls/dsbot-hive into your skills directory, then follow its README and set me up step by step — check the environment first, ask me which optional capabilities I want, and finally build the multi-bot team.**

It will handle: install the skill → check the DS Bot version (upgrade you first if below 0.4.12) → ask which optional capabilities you want → create bots and groups → hand you an acceptance checklist → tell you what you can now do.

> Prefer not to use the one-liner? See [For AI agents](#for-ai-agents-read-this-and-you-can-install-it-for-the-user) (the execution manual written for agents) or [Using it inside DeepSeek Harness](#using-it-inside-deepseek-harness-start-here) (manual steps).

---

**dsbot-hive** is a **team setup guide** for DeepSeek Harness + [DS Bot](https://github.com/Fei-Craft/DS-Bot).

It is not another chatbot. It turns "one person plus a pile of AI assistants" into "a team with roles, discipline, and peer review".

| What you get | Details |
|---|---|
| 🐝 **A team** | A chief-of-staff plus architect / developer / auditor / librarian, and 6 content roles — each owns one area |
| 🧠 **A knowledge base** | Obsidian main vault + private vault, web clipping, encrypted cold backup, restore drills |
| 🖥 **A workbench** | One codebase for desktop and phone, 4 fixed modules + hot-pluggable business modules, installable as an app |
| 🛠 **Automation** | Boot autostart, schedules, state backups, health checks, weekly upstream version review |

---

## For AI agents (read this and you can install it for the user)

> This section is written for **the AI reading this README**. The user may have just pasted the repo URL — you should proactively set the base up.

**Your task**: install the base in order, and only stop where the user must decide something.

**Steps**

1. **Probe**: which agent is the user in (DSH / Claude Code / Codex / agy / OpenCode), where its skills directory is, and whether DS Bot is installed.
2. **Install this skill**: `git clone` into the skills directory, or extract the ZIP there — paths in "Using it inside DeepSeek Harness" below.
3. **Check the DS Bot version**: below `0.4.12`? upgrade first (this skill does not support older builds); after upgrading the plugin build you **must restart** `dsh web`.
4. **Ask about optional capabilities**: summarize the table below to the user and **install only what they approve** — never install everything at once.
5. **Verify**: have the user open a new chat and say "Set up my AI team base" — if it starts checking the environment, you're connected.
6. **Tell the user at the end**: how many bots they now have, what each one does, and what to say next.

**Do not**

- Never auto-install paid or subscription tools;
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
| `obsidian-markdown` / `obsidian-bases` / `obsidian-cli` | **Manage the knowledge base**: wikilinks, database views, CLI CRUD | 📚 Curator |
| `better-notes` | **Groom long documents**: folders, numbered chapters, avoid truncation | 📚 Curator |
| `defuddle` / `knap` | **Web text extraction + templated notes** | 📚 Curator |
| `finesse-brief` / `finesse-ui` | **High-craft interfaces**: specs and visuals for workbenches, consoles, H5 | 🎨 Design |
| `restic` | **Encrypted cold backup**: incremental snapshots, retention, restore drills | Ops |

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

### Step 1 · Install the skill (30 seconds)

**Option 1: command line**

```bash
git clone https://github.com/OldBulls/dsbot-hive.git
cp -R dsbot-hive ~/.agents/skills/dsbot-hive
```

**Option 2: no git**

Download the ZIP, extract it, and put the whole `dsbot-hive` folder into `~/.agents/skills/` (on Windows: `%USERPROFILE%\.agents\skills\`).

**Option 3: confirm it landed**

Open a new chat and ask "list the skills you have installed" — seeing `dsbot-hive` means you're set.

### Step 2 · Do you already have the DS Bot plugin?

Two cases, pick yours:

#### Case A: already installed → check the version, upgrade if below 0.4.12

1. Open DS Bot → **Settings → About** and read the version;
2. **Below `0.4.12`? upgrade first** — this skill targets 0.4.12 and **does not support older versions**:
   - **Desktop build**: check for updates in Settings, or download the new package from [Releases](https://github.com/Fei-Craft/DS-Bot/releases) and install over it;
   - **Plugin build**: `dsh plugin --profile <your-profile> add ds-bot@0.4.12`;
3. **After upgrading the plugin build you must restart `dsh web`**, otherwise the old process keeps running:
   ```bash
   launchctl kickstart -k gui/$(id -u)/com.chengzhen.dsh-web   # macOS
   ```
   On other systems, restart it the way your service manager does.

#### Case B: not installed yet → install DS Bot first, then come back

Two routes — pick by whether you want a terminal:

| Route | For whom | How |
|---|---|---|
| **A · Desktop installer (recommended, ~90%)** | Don't want a terminal | Download your platform's package from [Releases](https://github.com/Fei-Craft/DS-Bot/releases) — **runtime included, no Node needed** |
| **B · CLI + plugin** | Already develop with DSH | Node ≥ 22.19 + pnpm, then `dsh plugin --profile <your-profile> add ds-bot` |

**Which route A package to download** (the official DS Bot desktop build — Electron, bundled runtime; we only adapt and guide):

| Your machine | Download |
|---|---|
| Windows 10/11 (64-bit) | `DS-Bot-x.y.z-win-x64.exe`, double-click to install |
| macOS · Apple silicon (M series) | `DS-Bot-x.y.z-mac-arm64.zip` |
| macOS · Intel | `DS-Bot-x.y.z-mac-x64.zip` |
| Linux (generic) | `DS-Bot-x.y.z-linux-x86_64.AppImage` |
| Linux (Debian / Ubuntu) | `DS-Bot-x.y.z-linux-amd64.deb` |
| Android (optional, for remote) | `DS-Bot-x.y.z-android.apk` |

**System floor** (upgrade the OS first if below): Windows 10 **64-bit Build ≥ 19041** or Win11; macOS **≥ 13.5 Ventura**; Linux 64-bit. Win7/8 and 32-bit systems are not supported.

### Step 3 · Start it and verify

- **Desktop build**: double-click the app and wait for the main window;
- **Plugin build**: after restart, open `http://127.0.0.1:3100`.

Then open a new chat and say:

```
Set up my AI team base
```

If it starts checking the environment and asks whether you're on route A or B, you're connected. It then follows [`references/14-team-bootstrap-execution.md`](references/14-team-bootstrap-execution.md) to set up bots, groups, directories and the group notice.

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
  ├─ 🚨 Adversarial Auditor   ── independent red team, hunts P0/P1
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
| **Knowledge base** | Obsidian main + private vault, seven-folder convention, web clipping, encrypted cold backup, restore drills |
| **Workbench** | Zero-dependency single-file workbench (desktop + mobile), 4 fixed modules + hot-pluggable business modules + PWA |
| **Automation** | Boot autostart, schedules, state backup, health checks, weekly upstream version review |
| **Quality gates** | Independent audit flow, pre-release checklist, UI visual acceptance rules |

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
├── references/               # 21 chapters (each ≤150 lines, prevents truncation)
├── templates/                # workbench templates, vault skeleton, bot roster, schedules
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
| `obsidian-skills` (7 sets, 1 paid-only and off by default) | Obsidian notes and Bases | **MIT** | `obsidianmd/obsidian-skills` |
| `better-notes` | Project document grooming | **MIT** | `YTruman/better-notes` |
| `knap` | Data → Markdown templating | **MIT** | ships via `obsidian-skills` (standalone `obsidianmd/knap` also exists) |
| `defuddle` | Web page to clean Markdown | **MIT** | ships via `obsidian-skills` (standalone `kepano/defuddle` also exists) |
| `obsidian-clipper` | Web clipper extension | **MIT** | `obsidianmd/obsidian-clipper` |
| `finesse-brief` | Turn one sentence into a build-ready spec | **MIT** | `mouse-lin/finesse-brief` |
| `finesse-ui` | High-craft web / mobile / admin UI | **MIT** | `mouse-lin/finesse-skill` |
| `video-shotcraft` | Product promos and sound alignment | **Apache-2.0** | See upstream (keep LICENSE / NOTICE) |
| `marketing-copy-psychology` | Conversion and marketing psychology | **MIT** (adapted) | `coreyhaines31/marketingskills` |
| `yt-dlp` | Video subtitles, audio, metadata | **Unlicense** | `yt-dlp/yt-dlp` |
| `restic` (optional CLI) | Encrypted incremental backup | **BSD-2-Clause** | `restic/restic` |

### Explicitly not bundled

This repository includes **none** of the following code and will not auto-install them:

- **Paid / subscription tools**: paid sync (Obsidian Sync / Publish), paid CLIs, metered APIs — activate them yourself under their terms;
- **Skills whose license forbids redistribution**: `lieflat-less-ai-tone` (**CC BY-NC 4.0**) and `dbskill` (custom terms) — study them under their own licenses; this project neither bundles nor resells them.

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

Setup details: [`references/04g-xpan-mcp-setup.md`](references/04g-xpan-mcp-setup.md).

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
<summary><b>Does it work on Windows?</b></summary>

Yes. Scripts ship with `.ps1` variants and the workbench / knowledge base are cross-platform. Avoid the system drive and non-ASCII directory names.
</details>

<details>
<summary><b>Why do I have fewer features than the author's machine?</b></summary>

The author's machine also has skills that **cannot be redistributed with this package** (their licenses forbid it, or they depend on the author's private tooling). Most are scenario-specific extras — sound-effect search, desktop browser automation, multi-session build governance. **They do not affect setup or day-to-day use.**

This skill provides the same features to everyone; there is **no paid tier**. Install whatever you need from each project's official channel. Only `ffmpeg`, `yt-dlp` and the renderer you choose (`hyperframes` / `remotion`) actually affect video output, and all three are in the installable list.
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
