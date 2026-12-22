---
name: yt-dlp-watch
description: 联动 yt-dlp 提取 B站、YouTube、抖音、小红书、播客等千站视频的原生字幕、纯音频、结构化元数据与参考样片，供知识库入库、竞品拆解与视频拉片使用；需自行安装 yt-dlp，watch 为可选，缺失时跳过帧级拆解。触发词：yt-dlp、下载视频、抽字幕、提取字幕、抽音频、逐字稿、竞品视频拆解、拉片、YouTube、B站链接、视频链接提取。
version: 1.0.1
license: MIT
---

# yt-dlp-watch · 音视频字幕、音频与元数据低耗提取规范

本技能依赖自行安装的 `yt-dlp`（支持 B站、YouTube、抖音、小红书、播客等 1000+ 站点）。运行前用 `command -v yt-dlp` 探测是否可用；未安装时提示本人先安装，不要代为安装。帧级画面拆解为可选项，由 `watch` 技能承担，缺失时跳过该步。

## 强制调用顺序（低耗优先，严禁一上来就下整部 4K 视频）

1. **第 1 步 · 先拉元数据（零下载，秒拿标题/标签/章节/时长/数据）**：
   ```bash
   yt-dlp --dump-json --no-playlist "<URL>"
   ```
2. **第 2 步 · 优先只抽原生字幕（免下视频，直接喂知识库或文案拆解）**：
   ```bash
   mkdir -p /tmp/ytdlp
   yt-dlp --skip-download --write-subs --write-auto-subs --sub-langs "zh.*,en.*" --sub-format srt/vtt -o "/tmp/ytdlp/%(id)s.%(ext)s" "<URL>"
   ```
   > **实测提示**：B站绝大多数视频**没有 CC 字幕**，`--list-subs` 只返回 `danmaku xml`（弹幕）；此时 `--write-auto-subs` 会报 `There are no subtitles for the requested languages`，不是命令用错，是源站没字幕。B站要逐字稿请直接走第 3 步抽音频 + Whisper 转写，别在字幕上反复试。YouTube 的原生字幕通常可用。
3. **第 3 步 · 无原生字幕时再抽纯音频（给本地 Whisper / ASR 转文字）**：
   ```bash
   yt-dlp -x --audio-format mp3 --no-playlist -o "/tmp/ytdlp/%(id)s.%(ext)s" "<URL>"
   ```
4. **第 4 步 · 需要看画面与帧级拆解时，再转交 `watch` 技能**（按技能名引用，装好后再用）；需要沉淀笔记时交 `knap` / `obsidian-markdown`；需要做口播拆解时交 `dbs-script-flow`（可选，受限技能，需单独授权安装）/ `kelip-edit`。

## 红线
- 临时视频/音频一律落 `/tmp/ytdlp/` 或项目冷层目录，**严禁把大视频文件塞进 Obsidian 知识库热层目录**。
- 仅用于个人知识沉淀、竞品结构分析与合法参考，遵守平台版权与频率控制。
