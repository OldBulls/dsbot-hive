# 剪映 / CapCut 草稿导出（外置可选，零第三方依赖）

本分册对应 `dsbot-hive 2.22.0` 新增的按需可选能力 `opsTooling.draftExport`（`optional: true`，不安装客户端也不阻断底座主流程）。通过纯 Node.js 标准库（MIT，零 npm/Python 依赖），把成片/分段视频、独立口播音轨、可选 BGM、`bilingual-captions-v1` 双语字幕 IR（或单行 `.srt`）及 `native-chapters.json`，**正向导出为剪映专业版（`12.0+`）与 CapCut 桌面版可直接打开精修的明文标准草稿包**。

## 一、核心边界与防坑铁律

1. **只正向新建，绝不反读或篡改用户既有加密草稿**：剪映 `6.0+`–`12.0` 会加密客户端保存的既有草稿主文件；本工具绝不读取或解密用户旧草稿，仅从零生成向下兼容的标准明文 JSON 草稿（`draft_content.json` + `draft_info.json` 同构双写、`draft_meta_info.json`、`draft_export_manifest.json`）。
2. **默认导出独立便携包（`--out-dir`），零宿主机路径泄露**：所有输入媒体自动按内容 SHA-256 去重拷贝至 `Resources/media/`，草稿 JSON 内统一写入剪映/CapCut 可迁移占位路径，整包可跨机器移动且 `sanitize-scan` 为 0 命中。仅当本人显式传 `--install-to-drafts` 时才写入本机草稿根目录下的独立新子目录。
3. **外源草稿防误删保护**：即便显式传 `--overwrite`，也**只允许覆盖携带 `draft_export_manifest.json`（`kind: "dsbot-hive.draft-export-manifest"`）的导出目录**；遇到无此清单的用户原生草稿立即硬拒（`DE_FOREIGN_DRAFT_PROTECTED`）。
4. **原声唯一控轴与纯净画面**：消费 `bilingual-captions-v1` IR 时，原声与译文拆为两条独立 `text` 轨，导出后反向复算 `baseline_cues_sha256` 强制 `0 ms` 零漂移，`config.maintrack_adsorb` 固定为 `false`；单条字幕禁换行；`native-chapters.json` 仅作旁件保存，绝不在画面内绘制进度条。
5. **macOS 系统扩展属性默认无害忽略**：全链路不调用 `xattr`，输入文件或草稿目录附带 `com.apple.provenance` / `com.apple.quarantine` / `com.apple.macl` 等系统属性时一律正常放行。

## 二、常用命令速查

### 1. 只读环境与客户端草稿根探测（恒退 `0`）

```bash
node scripts/draft-export.mjs probe --json
node scripts/draft-export.mjs probe --target capcut --json
```

### 2. 正向导出便携草稿包（推荐默认路径）

```bash
node scripts/draft-export.mjs build \
  --video ./clip1.mp4 --video ./clip2.mp4 \
  --audio ./voiceover.wav --mute-video-audio \
  --bgm ./bgm.mp3 --bgm-volume 0.18 --bgm-fade-in-ms 500 --bgm-fade-out-ms 1200 \
  --captions-ir ./captions.ir.json \
  --chapters ./native-chapters.json \
  --target jianying --name "双语口播精修版" \
  --out-dir ./out/jianying-draft --json
```

- 分段精确裁剪可改用 `--clips-json <clips.json>`（`[{"path":"./a.mp4","in_s":0.5,"out_s":8.0}]`）；
- 超长 BGM 自动裁齐音视频主轴（防黑屏长尾），短 BGM 可加 `--bgm-loop` 铺满；
- 如需直接落盘到本机剪映/CapCut 草稿根目录，将 `--out-dir` 替换为 `--install-to-drafts [--drafts-root <dir>]`。

### 3. 离线完整性、零漂移与脱敏校验

```bash
node scripts/draft-export.mjs validate \
  --draft-dir ./out/jianying-draft \
  --expected-ir ./captions.ir.json \
  --verify-media --strict-portable --json
```

## 三、跨平台默认草稿根目录

| 系统 | 剪映专业版（`--target jianying`） | CapCut（`--target capcut`） |
| --- | --- | --- |
| macOS | `~/Movies/JianyingPro/User Data/Projects/com.lveditor.draft` | `~/Movies/CapCut/User Data/Projects/com.lveditor.draft` |
| Windows | `%LOCALAPPDATA%\JianyingPro\User Data\Projects\com.lveditor.draft` | `%LOCALAPPDATA%\CapCut\User Data\Projects\com.lveditor.draft` |
| Linux | 无官方桌面客户端，仅支持 `--out-dir` 导出便携包后拷贝至 macOS/Windows 打开 | 同左 |

## 四、退出码与常见排障

| 退出码 | 典型错误码 | 处理方式 |
| :---: | --- | --- |
| `0` | — | 成功（`probe` 恒退 `0`，客户端缺失不阻断主流程） |
| `1` | `DE_SPOKEN_CLOCK_DRIFT` / `DE_CAPTION_MULTILINE` / `DE_CAPTION_OVERLAP` | 先用 `scripts/bilingual-subtitles.mjs compile`（见 `references/41-bilingual-subtitles.md`）生成合规双轨 IR，再重新导出 |
| `1` | `DE_FOREIGN_DRAFT_PROTECTED` / `DE_ENCRYPTED_DRAFT_UNSUPPORTED` | 目标目录属用户原生或加密草稿，已自动保护；请更换输出目录名 |
| `1` | `DE_DRAFTS_ROOT_UNAVAILABLE` | 客户端尚未初始化或位于 Linux，请改用 `--out-dir` 导出便携草稿包 |
| `2` | `DE_BAD_ARGS` / `DE_UNKNOWN_FLAG` / `DE_UNSAFE_PATH` | 检查必填/互斥参数（`--out-dir` 与 `--install-to-drafts`、`--video` 与 `--clips-json`、`--captions-ir` 与 `--srt`）与路径合法性 |
| `3` | `DE_FFPROBE_MISSING` | 安装 FFmpeg/ffprobe 并确认在 `PATH` 中，或通过 `--ffprobe-bin` 指定 |
