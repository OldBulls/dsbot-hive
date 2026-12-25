# 41 · 英文识别与中英双语字幕工具链（外置可选，零第三方依赖）

> 蜂群只用[首屏原句](../README.md#hive-start)和[官方版本清单执行卡](20-update-prompt.md)。本能力默认按需启用，不装不阻塞主流程；正常断行、导出与烧录路径 100% 确定性本地脚本执行，**不唤醒大模型**。

## 一、核心原则：原声控时，翻译独立展示

- **时钟物理隔离**：原声轨道（`spoken_track`）是唯一母钟，强制 `task: "transcribe"`、`translate_to_en: false`、`affects_spoken_clock: false`；译文只做展示，严禁参与剪辑时间估算（规避英译引入秒级剪辑漂移）。
- **100% 商用合规**：本地转写默认首选 **100% MIT 的 `faster-whisper==1.2.1`**（新建私密环境不装 `whisperx`/`pyannote`/`torch`，同时无感复用既有 `watch` 环境与本地缓存）；双语字幕编译、导出与烧录工具链为纯 Node.js 内置模块，零第三方 npm 包。
- **两段式零漂移工作流**：
  1. **阶段 A（锁定原声基准 IR）**：由 `asr.json` 或 `.srt` 编译未翻译单轨原声 IR（`spoken.ir.json`），拆句时自动派生 `${rawId}_a/_b` 与 `parent_id`；
  2. **阶段 B（直通注入译文）**：将 `spoken.ir.json` 直接作为 `--spoken` 传入 `compile --mode bilingual`，原声 `cues[]` 与 `baseline_cues_sha256` 一字不改；
  3. **阶段 C（联调终验）**：搭配 `director-cut-studio v0.7.0` `video-qc.mjs inspect --subtitles bilingual.ir.json --spoken-baseline spoken.ir.json`，强制 `spoken_clock_drift_ms === 0`。

## 二、本地英文 / 中英混说词级转写（`scripts/local-transcribe.mjs`）

```bash
# 1. 只读体检（已缓存模型仅需 0.5 GiB 空盘，不再被 8 GiB 误拦）
node scripts/local-transcribe.mjs probe --json

# 2. 纯英文或中英混说词级转写，原子写出秒级（3 位小数）asr.json
node scripts/local-transcribe.mjs run "sample.mp4" --language en --word-timestamps --out work/asr.en.json --json
node scripts/local-transcribe.mjs run "mix.mp4" --language auto --word-timestamps --out work/asr.mix.json --json
```

- `--language auto` 在 `faster-whisper` 下自动启用 `language=None, multilingual=True, task="transcribe"`；`--out` 输出的所有 `start/end` 单位恒为秒（3 位小数）并自带 `id: "seg_0001"`。
- 显式传入旧回退引擎 `--engine whisperx` 时不支持 `--word-timestamps` / `--language auto`，缺依赖或离线资源受限时返回精确中文提示并建议改用默认 `--engine faster-whisper`。

## 三、双语字幕编译、导出与烧录（`scripts/bilingual-subtitles.mjs`）

统一退出码：`0` = 成功，`1` = 业务/排版/字体/烧录门禁阻断，`2` = CLI 参数或路径非法，`3` = 缺 `ffmpeg >= 5.1` / `ffprobe` 或缺 `libass` (`ass`) 滤镜。

```bash
# 1. 实测本机可用字体与 FFmpeg libass（严禁按 OS 盲猜）
node scripts/bilingual-subtitles.mjs probe-fonts --json

# 2. 阶段 A：编译并冻结单轨原声基准 IR（9:16 竖屏 / 16:9 横屏）
node scripts/bilingual-subtitles.mjs compile \
  --spoken work/asr.mix.json --mode zh-single --aspect 9:16 \
  --out work/spoken.ir.json --overwrite --json

# 3. 阶段 B：继承冻结原声 IR 挂载译文，生成 bilingual-captions-v1 IR
node scripts/bilingual-subtitles.mjs compile \
  --spoken work/spoken.ir.json --mode bilingual --aspect 9:16 \
  --translation work/trans.json --target-lang en \
  --out work/bilingual.ir.json --overwrite --json

# 4. 导出 .zh.srt / .en.srt / .bilingual.srt / .ass / .remotion.json（可选 --chapters-in 生成 native-chapters.json）
node scripts/bilingual-subtitles.mjs export \
  --ir work/bilingual.ir.json --out-dir work/sub-out --prefix captions --overwrite --json

# 5. 跨平台 cwd 纯 ASCII 相对路径免转义烧录（自动校验帧数、音轨与 faststart）
node scripts/bilingual-subtitles.mjs burn \
  --video work/source.mp4 --ass work/sub-out/captions.ass \
  --out work/burned.mp4 --overwrite --json
```

## 四、排版红线与安全区基线

| 维度 | 竖屏（`9:16` / `4:5`） | 横屏（`16:9` / `1:1`） | 说明 |
| --- | --- | --- | --- |
| 原声中文/混说上限 | `<= 14` 字（双语宽限 `15` 记告警） | `<= 20` 字（双语宽限 `21..22` 记告警） | 原子分词禁劈英文词、自动借字消孤字、去行尾标点 |
| 纯英文单行上限 | `<= 36` 字符 | `<= 44` 字符 | 折叠连续空白计字符；超限默认退 `1` 报 `SUB_COMPILE_OVERFLOW` 绝不截断 |
| ASS 安全区与防折行 | `WrapStyle: 2`，`MarginL/R >= 80`，下轨 `>= 220`、上轨 `>= 下轨+48` | `WrapStyle: 2`，`MarginL/R >= 64`，下轨 `>= 44`、上轨 `>= 下轨+42` | 严禁画内自绘进度条；章节仅走 `native-chapters.json` |

## 五、跨平台字体实测与排障

- **macOS**：按 `fc-list` 与 `/System/Library/Fonts` 实测优先选用 `Hiragino Sans GB` / `Heiti SC` + `Helvetica Neue`。
- **Windows**：实测 `%WINDIR%\Fonts` 下的 `Microsoft YaHei`（`msyh.ttc`）/ `SimHei` + `Segoe UI`；烧录全程切入同盘临时 `stageDir` 以纯 ASCII `ass=filename=captions.ass` 运行，根除盘符冒号、反斜杠与中文目录转义报错。
- **Linux / 无头环境**：通过 `fc-list` 实测 `Noto Sans CJK SC` / `Source Han Sans SC` / `WenQuanYi Micro Hei`；如未装系统 CJK 字体，先装 `fonts-noto-cjk`（SIL OFL 1.1）或通过 `--fontsdir <dir>` 挂载商用合规字体目录（拒绝软链），否则含中文烧录硬拒报 `SUB_CJK_FONT_MISSING` 防止出片出现豆腐块。
