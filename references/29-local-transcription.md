# 29 · 在电脑上把视频转成带时间的文字

让助手先检查电脑。适合就默认使用 large-v3 本地转写，先用一段清晰短片验证速度和错字。音视频留在本机，无需云端接口或安装 `watch`。逐字稿可能包含隐私，分享前请检查。

需要同时检查媒体工具、转写和可选画面文字识别时，见[分册 38](38-video-extraction-deps.md)。

## 先看电脑能不能跑

首次安装完成 FFmpeg 后、升级或看片前，助手在底座技能根目录运行以下命令。其他目录下把脚本名换成带引号的完整路径。

```bash
node scripts/local-transcribe.mjs probe --json
```

`probe.mjs`、`update.mjs check --json`、`upgrade-audit.mjs --json` 也会给出 `localTranscription`。检查只读，不安装、不加载模型、不下载。内存和可用磁盘以 GiB 计，磁盘取数据和模型缓存所在位置的较小值。

- `eligible=false` 时按 `issues` 逐项说明。例如「可用磁盘不足 8 GiB，本地转写默认关闭。可以继续用现成字幕、抽取画面或人工听审。」不影响其他功能，也不自动转用云端。
- `eligible=true` 表示配置达标。默认按需启用，执行时重新检查，无需修改系统设置。
- `readyToTry=true` 表示环境和缓存均已找到，直接预热或试转。只查到文件还不能保证转写成功。
- `installed=true` 且缺模型时，优先沿用当前环境，只补模型。自动选择优先有缓存的引擎，同等条件依次为 **MIT `faster-whisper`（首选默认）**、WhisperX（旧环境兼容回退）、Whisper。已装在其他位置时，只有 `local-transcribe.mjs` 的 `probe`、`setup`、`run` 可追加 `--python "解释器绝对路径"` 指向可信环境中的 python 或 python.exe。
- **三级磁盘门槛**：环境与模型均已缓存在本机时仅需 `0.5 GiB` 可用空间（不再被 `8 GiB` 误拦）；模型已缓存仅缺 venv 需 `1.5 GiB`；冷下载模型仍需 `8 GiB`（`large-v3`）或 `5 GiB`（`small`）。默认 `large-v3` 绝不自动降级 `small`。
- 会检查底座环境、常见的 watch 虚拟环境、当前环境和系统路径。不会改写 watch 设置或把它加入自动安装清单。

默认 large-v3 模型约 2.9 GB，硬件门槛更高。保守起点为 macOS、Linux 或 Windows 的 64 位 x64 或 arm64、至少 2 个逻辑核、16 GiB 内存、8 GiB 可用空间。还需 64 位 Python 3.11 或 3.12，以及能运行的 FFmpeg。平台缺少兼容安装包时仍可能无法安装。先用处理器运行，无需独立显卡。

## 已有环境先试用，缺什么补什么

1. 有环境和缓存时，助手直接执行离线预热。也可以直接试转，首次调用会加载模型。

```bash
node scripts/local-transcribe.mjs setup --json
```

2. 如需下载，先告诉学员「本地转写能把口播变成带时间的文字。默认 large-v3 模型约 2.9 GB，WhisperX 依赖还需额外空间。需要联网下载依赖和模型，是否同意？」已授权同一范围时直接继续。未同意就暂停下载。
3. 获准后由助手运行下列命令。按需创建用户目录下的 `.dsbot-hive/transcription/venv`，仅安装 100% MIT 的纯二进制轮子 `faster-whisper==1.2.1`，并预热 large-v3（不安装 `whisperx`/`pyannote`/`torch`）。模型使用用户缓存。无须管理员权限，系统 Python 和项目目录保持不变。

```bash
node scripts/local-transcribe.mjs setup --yes --json
```

4. 预热成功后可说「本地转写已开启，正在用 large-v3 做短片验证。」按实际返回的 `engine` 介绍复用的引擎。预热成功时 `verified=false`，须继续试转。

## 用一段真实口播验收

把文件名替换成自己的本地文件。若从分册 28 获取素材，请使用成功结果中的 `audioPath`。不要把分享链接、字幕路径或整段返回结果当作音频传入。先选 10 至 30 秒的清晰中文口播。普通输出直接显示时间和文字，附加 `--json` 方便助手读取。

```bash
node scripts/local-transcribe.mjs run "我的短片.mp4" --json
node scripts/local-transcribe.mjs run "一段口播.wav" --engine faster-whisper --language auto --word-timestamps --out work/asr.json --json
```

- 支持 `--language zh|en|auto`（`auto` 适配语种未知或中英混说）、`--word-timestamps`（词级时间戳）与 `--out <asr.json>`（原子写出 3 位小数秒级转写结果，可直接喂给[分册 41](41-bilingual-subtitles.md) 双语字幕编译器）。

- `run` 只用本机已有模型，不能触发安装。每次最多 30 分钟，长文件先分段。请勿传网址。
- `verified=true` 且 `segments` 有起止秒数和有效文本才算试转成功。再对照原声核对专有名词和时间。`elapsedSeconds` 包含模型加载和识别耗时，首次加载可能较慢。输出可能有繁体字，同音字需人工检查。脚本不保存试转标记、片名、原文和音轨。
- 需要英文盲转时，单独切出英文片段并加 `--language en`。不传原稿或提示词。分段时间不能替代词级对齐、分册 27 的双通道核对和逐句听审。
- 看片仍按分册 28 抽帧并检查关键画面。助手不能根据文字声称看过画面。

## 低配电脑可自行选择 small

默认不自动降级。缺少大模型、试转失败或配置不够时，助手如实说明原因。需要节省空间时可由学员明确选择 small，要求至少 8 GiB 内存和 5 GiB 可用磁盘，首次完整安装预计约 1.5 GB，中文错字可能增多。先探测，缺少依赖或模型并获准下载后再运行第二条。每次都要显式指定 small。

```bash
node scripts/local-transcribe.mjs probe --model small --json
node scripts/local-transcribe.mjs setup --model small --yes --json
node scripts/local-transcribe.mjs run "我的短片.mp4" --model small --json
```

## 暂时装不了时，一次补一步

1. 缺 Python 时从 python.org 安装 3.11 或 3.12，保留原有版本。Windows 用 `py -3.12 --version`，macOS 或 Linux 用 `python3.12 --version`，装 3.11 时替换小版本。不要用 3.14 或 3.15 强装。
2. 缺 FFmpeg 时按阶段 3 安装并重新打开终端，执行 `ffmpeg -version` 查看版本。缺虚拟环境组件时请管理员补齐对应的 venv 组件。助手不自行提权。
3. 找不到网络、写入受限或出现许可要求时，先暂停。让用户确认可访问软件源、模型源和用户数据目录，阅读并接受相应条款后再重试。不要在聊天里贴密钥。
4. 也可请管理员在个人数据目录中手动创建一个新环境。仅在已授权下载后执行。下列目录名适用于尚未创建同名环境时。

macOS 或 Linux

```bash
python3.12 -m venv "$HOME/voice-env"
"$HOME/voice-env/bin/python" -m pip install "whisperx==3.8.6" "faster-whisper==1.2.1" "transformers==4.57.6"
node scripts/local-transcribe.mjs setup --python "$HOME/voice-env/bin/python" --yes --json
```

Windows 的 PowerShell

```powershell
py -3.12 -m venv "$HOME\voice-env"
& "$HOME\voice-env\Scripts\python.exe" -m pip install "whisperx==3.8.6" "faster-whisper==1.2.1" "transformers==4.57.6"
node scripts/local-transcribe.mjs setup --python "$HOME\voice-env\Scripts\python.exe" --yes --json
```

5. 重跑试转命令时带上相同的 `--python` 参数。如果没有兼容包、缓存损坏或仍无法加载，明确说明未通过，保留已有文件，继续用字幕、抽帧或用户选定的外部工具。


## 缓存与网络排查

- 只有部分缓存或预热失败时，保留原缓存，先检查网络和可用磁盘。对于 WhisperX 和 faster-whisper，可切换到新的空目录，确认重新下载体积并获准后，再运行 `setup --yes` 和短片试转。下次也要使用相同的缓存目录。切勿删除其他软件共用的模型。
- macOS 或 Linux 在当前终端执行 `export HF_HUB_CACHE="$HOME/.cache/hive-asr-retry"`。Windows 的 PowerShell 执行 `$env:HF_HUB_CACHE = "$HOME\hive-asr-retry"`。
- 自动安装支持不含账号密码的 `HTTP_PROXY`、`HTTPS_PROXY` 和指向本地证书文件的 `SSL_CERT_FILE`、`REQUESTS_CA_BUNDLE`。需要企业镜像或认证代理时，请由管理员按上文手动配置环境，勿把凭据交给助手。
- 已有 Whisper 可被识别和复用，需单独验证实际转写。当前离线样片仅验证过 WhisperX 和 faster-whisper 的 small，实际速度和错字率以本机试转为准。
