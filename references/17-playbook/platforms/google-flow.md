# Google Flow：Web UI 自动化与取证脱敏踩坑实录

> 适用前提：通过 `ego-browser`（ego-lite）驱动 Google Flow Web 端（`flow.google.com`）按需生成空镜/B-roll；无官方公开 API，页面结构随版本可能迭代，**每次 UI 改版前先跑只读 `doctor` / `preflight`**（2026-12 实测有效；若选择器变化，按本表定位更新 `scripts/lib/flow/ui.mjs`）。

## 高频踩坑总表（问题 / 根因 / 解法）

| 问题现象 | 根因 | 固定解法（已下沉到 `scripts/lib/flow/`） |
|---|---|---|
| 点击生成后报 `Something went wrong`（未扣费），输入框其实为空 | Flow 的 prompt 框是 ProseMirror 富文本编辑器，`page.fill()` 对其为空操作，`/` 命令菜单也不会由 `fill` 触发 | 必须点击定位 `[role=textbox]` 后用真实键盘 `page.keyboard.type()` 逐字符输入（先键入 `/` 选 `/video` 直接模式），写入后回读 `innerText` 校验非空再点生成 |
| 等待生成完成时一直判为 0 个视频或提前下载报找不到 Download 按钮 | ① 直接模式提交后会跳进 `/chat/<id>`，媒体网格不在当前 DOM；② 媒体卡是 `FLOW-GRID-TILE-CONTAINER`（`<video>` 隐藏、`<img>` 为缩略图），且生成中就会先出现带 `%` 进度的占位瓦片 | 提交后回 `/project/<projectId>` 的 All media 网格轮询；仅将同时满足「存在 `button[aria-label="Download"]` 且不含 `<100%` 进度文本」的瓦片计入 `readyTiles`；hover 后重试多次再点下载并接管 `waitForEvent('download')` |
| 刚打开首页查项目或读余额偶发报 `FLOW_BALANCE_UNREADABLE` / 找不到 `New project` | 首页项目列表、Settings 弹窗 credits 与 `one.google.com/ai/activity` 每日额度均异步渲染，固定 `sleep(1500)` 在网络略慢时直接读空 | 统一改用有界轮询（`waitFirstProject`、`Settings` 文本轮询、`activity` 文本轮询，每次 500ms 最多 10–12s）代替单次固定延时 |
| 失败重试或 `--resume` 时重复点击 Generate，或重复下载生成 `_02.mp4` | ① `pendingClickFor` 遇到旧失败记录后未在新的 `generate_clicked` 重置 `resolved`；② 崩溃恢复时重新调用 `nextSeq()` 算文件名 | ① 扫描账本按时间顺序遇到新点击立即重置 `resolved = false`；② 开跑落盘固定的 `destPaths` 到 `runs/<runId>.json`，`--resume` 优先复用已登记资产与原目标路径 |
| 首跑 3 积分冒烟被 `preflight` 自动升级成 9 积分（720p） | `preflight` 按实时余额重跑降档阶梯时未透传 `smokeOnly` 封顶标记 | `plan.smokeOnly` 透传给 `applyPreflight()`，并在 `planDigest` 变化后自动二次核对新参数的 UI 报价（最多 2 轮） |
| 证据截图或 UI 输出泄露账号名、头像或个人邮箱，甚至脱敏失败静默保留原图 | 仅裁固定宽度无法遮全右上角与侧栏头像；硬编码个人姓名无法保护其他账号；`ffmpeg` 失败若静默吞错会把未脱敏原图留在磁盘 | ① 文本脱敏采用「通用邮箱正则 + 侧栏结构正则 + 运行时 DOM 动态抽取账号标签（落盘前删除）」零硬编码方案；② 截图对左侧账号栏与右上头像区实心涂黑；③ `redactEvidence()` 失败时**立即删除原图并抛出 `FLOW_REDACT_FAILED`**（单测兜底） |
| `run.finishedAt` / `approval.consumedAt` 早于 `generate_clicked` 与 `charge` | 整次 `runFlowRun()` 复用函数入口的 `now` 对象，跨分钟生成后仍用开跑时间戳收尾 | 开跑取 `startNow`，整 run 结束及 `--abandon` 强制取当前实时时钟 `endNow = new Date()` 落盘并由异步耗时单测守护 |
| 仅凭 contact 拼图或 8 张全图未做局部放大就判 `pass`，漏看小字与边缘畸变 | `qc.mjs` 原先只拦 `framesChecked < 8`，不校验 `cropsChecked` | `flow-media.mjs qc` 强制要求磁盘存在 ≥1 张 3–4× 局部放大裁剪图（`--crop auto` 或指定帧坐标），`cropsChecked === 0` 时 `pass` 直接抛 `FLOW_QC_INCOMPLETE` |
| Windows 下长内联脚本超 `cmd.exe` 8,191 字符上限且触发 `%VAR%` 展开 | `spawnSync(..., ['nodejs', '-e', script], { shell: true })` 把 8k–12k 字符脚本塞进命令行参数 | `runEgoScript` 改走 `ego-browser nodejs` 标准输入管道（`input: script`，官方支持至 64 MiB），命令行仅保留 `ego-browser nodejs`（由三系统 CI `flow-media.test.mjs` 实测守护） |

## 禁止事项（任何情况下不得绕过）

1. **禁止调用未文档化内部接口**（`batchexecute`）或导出浏览器 Cookie / `storageState`。
2. **禁止点击高危文案控件**：运行时护栏在每次点击前校验元素文本与坐标，命中 `Upgrade / Subscribe / Get more / Buy / Purchase / Share / Delete` 立即中止；检测到用户接管浏览器（`ownership !== 'agent'`）自动让路报 `FLOW_BUSY`。
3. **禁止重写历史账本**：`ledger.jsonl` 严格 append-only，异常复盘仅追加 `adjustment` 行，不覆盖历史事件。
