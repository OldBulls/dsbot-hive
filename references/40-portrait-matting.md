# 40 · 外置可选人像抠像（绿幕直出 / MODNet 视频 / BiRefNet-Lite 封面）

> 本能力为**外置按需可选模块（P3）**，零随包模型权重、零静默联网下载、100% 商用合规（Apache-2.0 / MIT）。不安装完全不影响底座、知识库与日常创作主流程。

## 一、定位与选型（双场景分层）

1. **口播视频人像抠像（`video`）**：
   - **绿幕/蓝幕/纯色实拍**：直接用 `--engine chromakey`（默认 `0x00b140` + 自动绿/蓝幕去溢色 `despill`），零下载、零 Python 依赖，仅需本机 `ffmpeg >= 5.1`；
   - **实景无绿幕口播**：首选 **`MODNet`（Apache-2.0，`24.69 MiB` / `25.89 MB` FP32 ONNX）**，双 `ffmpeg` 流式管道（`-fps_mode passthrough`，磁盘零 `.png` 中间帧）+ 纯 `numpy` 运动自适应 EMA 防抖与积分图 Fast Guided Filter；
   - **输出三格式**：
     - `webm-alpha`（`.webm`，默认，VP9 `yuva420p` + `alpha_mode=1`，`hyperframes` / `remotion` 浏览器直读）；
     - `matte-pair`（`.mp4` + 伴生 `.meta.json`，Full-Range `yuvj420p` + `color_range=pc` 灰度遮罩，供后期 `alphamerge` 零损合成）；
     - `prores4444`（`.mov`，`prores_ks -profile:v 4`，透明 ProRes 4444，供专业非编软件使用）。
   - 在 `director-cut-studio` 六类路由中，人像抠像产物归属 **`real_footage`**，非 AI 生成画面。
2. **静态图片人像抠像（`image`，免 `ffmpeg`）**：
   - 封面/海报/贴纸首选 **`BiRefNet-Lite`（MIT，`109.23 MiB` / `114.54 MB` FP16 ONNX，固定 `1024×1024` 静态输入，内存门槛 `>= 8 GiB`）**，发丝与眼镜边缘精度高；内存 `< 8 GiB` 时 `--model auto` 自动改走 `MODNet`（`>= 4 GiB`），强制指定 `birefnet-lite` 会拦截防 OOM。输出 8-bit `RGBA PNG` 与可选 `mask.png`。

## 二、第 1 步：只读环境探测（零写盘，恒退出 0）

```bash
node scripts/portrait-matting.mjs probe --json
```

- 核对本机内存、磁盘、64 位 Python `3.11 / 3.12`（自动跳过 `3.14 / 3.15` 与 WindowsApps 桩）、`ffmpeg >= 5.1` 及 5 项编解码器（`libvpx-vp9` 编解码、`libx264`、`prores_ks`、`libopus`）。
- 助手必须先向用户清晰展示 `modelCatalog` 里的模型体积（含 Python 依赖约 `120 MB`）、SPDX 许可与安装路径（`~/.dsbot-hive/portrait-matting/`），**获明确同意后**才可执行 `setup --yes`。

### 三端安装 / 升级 FFmpeg `>= 5.1`

- **macOS**：`brew install ffmpeg`
- **Windows**：`winget install Gyan.FFmpeg`（安装后重开终端，确认 `ffmpeg -version`）
- **Linux (Ubuntu/Debian)**：`sudo apt-get update && sudo apt-get install -y ffmpeg`（如系统源版本低于 5.1，改用静态构建版）

## 三、第 2 步：显式授权安装与离线导入

```bash
# 仅装视频模型 MODNet（约 25 MB 权重 + ~120 MB 二进制依赖）
node scripts/portrait-matting.mjs setup --yes --models modnet --json

# 同时装视频 MODNet + 封面精修 BiRefNet-Lite（另加 ~115 MB 权重）
node scripts/portrait-matting.mjs setup --yes --models all --mirror hf-mirror --json

# 受限网络离线导入（自动校验精确字节数与 SHA-256）
node scripts/portrait-matting.mjs setup --yes --models modnet --model-file /path/to/modnet.onnx --json

# 离线自检与内存样本预热
node scripts/portrait-matting.mjs warm --json
```

- 安装独占私密目录 `~/.dsbot-hive/portrait-matting/`（POSIX `0700/0600`、Windows 受保护 DACL），仅安装 `onnxruntime`、`numpy`、`pillow` 三个纯二进制轮子（`--only-binary=:all:`，不装 OpenCV / PyTorch）。
- 未传 `--yes` 运行 `setup` 返回 `MATTING_CONSENT_REQUIRED`（退出码 `1`），零写盘、零联网。
- 镜像源支持 `hf-mirror` / `modelscope` / `huggingface` 自动回退，全部分站锁定 40 位不可变 `revision` 与唯一全文件 `sha256`。

## 四、第 3 步：日常视频与图片抠像命令

```bash
# 1. 绿幕口播零下载直出（VP9 透明 WebM，自动去绿边）
node scripts/portrait-matting.mjs video --input talk.mp4 --out talk-alpha.webm --engine chromakey --json

# 2. 实景无绿幕口播（MODNet 流式防抖，支持 webm-alpha / matte-pair / prores4444）
node scripts/portrait-matting.mjs video --input talk.mp4 --out talk-alpha.webm --engine modnet --format webm-alpha --json
node scripts/portrait-matting.mjs video --input talk.mp4 --out talk-matte.mp4 --engine modnet --format matte-pair --json

# 3. 封面/海报静态人像抠图（免 ffmpeg，输出 8-bit RGBA PNG + 可选灰度遮罩）
node scripts/portrait-matting.mjs image --input portrait.jpg --out subject.png --mask-out mask.png --model auto --json
```

## 五、商用红线与常见状态排查

- **严格禁入清单**：本模块永久拒绝 `briaai/RMBG-1.4/2.0`（CC BY-NC 4.0 非商用）、`RobustVideoMatting`（GPL-3.0 强传染）、`SGHM`（无商用授权）及含 DINOv3 权重；所有离线与在线权重均受 `models.lock.json` 黑名单与 SHA-256 硬闸保护。
- **退出码速查**：`0` = 成功 / `probe` 完成；`1` = 授权缺失、未安装、硬件/权限/校验/推理失败；`2` = 参数或路径非法（含同文件覆盖保护）；`3` = `video` 缺 `ffmpeg`/`ffprobe` 或版本 `< 5.1` / 缺目标格式编解码器。
- **常见错误处置**：
  - `MATTING_PYTHON_INCOMPATIBLE`：系统默认 Python 为 3.14/3.15 或 32 位，请安装 64 位 Python 3.11/3.12 或通过 `--python` 指定绝对路径；
  - `MATTING_FFMPEG_UNSUPPORTED`：升级 FFmpeg 至 `>= 5.1`（确保含 `libvpx-vp9`、`libx264`、`prores_ks`、`libopus`）；
  - `MATTING_HARDWARE_INSUFFICIENT`：`BiRefNet-Lite` 为固定 `1024×1024` 静态输入且需 `>= 8 GiB` 内存，低配机请改用 `--model modnet`（`>= 4 GiB`）或使用 `--model auto` 自动路由；
  - `MATTING_UNSAFE_HOME_DIR`：私密目录路径存在软链/Junction、未受管 `venv/` 或权限宽松，移走外部目录后按提示重建。
