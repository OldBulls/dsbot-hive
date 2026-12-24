# 39 · Google Flow 按需视频素材（可选进阶）

> 蜂群只用[首屏原句](../README.md#hive-start)和[官方版本清单执行卡](20-update-prompt.md)。未按官方版本清单核对前停止。下文阶段操作仅供核对后查阅。

> **可选声明**：Google Flow 按需空镜/B-roll 是**纯可选进阶能力**。默认不强制要求开通 Google Flow 或购买付费订阅；未安装 `ego-lite` / 未登录 Google Flow 时，**绝不阻断**多 Bot 底座、知识库、工作台及纯本地视频制作流程。

---

## 一、定位与适用边界

- **只补空镜与概念 B-roll**：仅用于实拍/录屏/代码动画难以替代的氛围空镜、抽象隐喻与场景过渡（`MT.SCENE` / `MT.METAPHOR` / `MT.MOOD` / `MT.INSTANCE`）。
- **硬禁用清单（绝不交给 AI 视频）**：任何大字、数据图表、产品 UI、时间轴、架构图、实证截图（`TXT.*` / `GFX.*` 共 30 类，或 `NEED.EVIDENCE`）一律走代码动画或真实录屏。
- **原声强制静音**：Flow 生成视频可能自带音轨，入剪辑轨前必须在 `sources.json` 标记 `audio: "muted"`、在分镜清单标记 `flow.muted: true`，防止原声串进成片。
- **跨平台通用目录**：运行态数据默认写入当前视频工作目录 `<工作目录>/_flow/`（或由 `FLOW_HOME` 指定），绝不写入只读 `<技能目录>`。

---

## 二、首次只读环境体检（零消耗）

执行纯只读探测（不启动浏览器、不写磁盘、未安装不报错退出码 `0`）：

```bash
node <技能目录>/scripts/flow-media.mjs probe --json
```

确认本机已有 `ego-browser`（ego-lite）与 `ffmpeg`/`ffprobe` 且你已在浏览器内登录自有 Google Flow 账号后，再跑只读能力探测：

```bash
node <技能目录>/scripts/flow-media.mjs doctor --home <工作目录>/_flow --json
```

`doctor` 仅读取登录态、可用模型列表（如 Omni 1.2 Flash / Veo 3.1 - Lite）、当前每日免费额度与月度重置周期，**绝不触发生成、0 积分消耗**。

---

## 三、成本控制与四道安全闸门

1. **每日免费额度优先**：无论是否订阅付费档，默认只消费每日赠送免费额度（`budget.monthlyAllow: false`、`monthlyBudgetCredits: 0`）。未显式授权月度预算前，月额度严格锁定不动。
2. **自动降档阶梯**：预算不足时按「分辨率（720p → 360p）→ 时长（缩至 ≥`minDurationS`）→ 生成条数（x4 → x1）→ 模型（同价候选）」顺序自动降档；仍不够直接延后（`deferred`），绝不擅自升档或买积分。
3. **点击前 UI 报价核对（`preflight`）**：在真正点击生成前，通过只读 UI 核对页面显示的实际消耗积分与本地估算完全一致；若单价变动立即停机（`FLOW_PRICE_MISMATCH`）。
4. **单次显式审批（`approve`）**：`flow-media.mjs run` **默认 dry-run（不打开浏览器）**；必须经你本人明确批准生成 `approval`（绑定 `planDigest` + `snapshotId` + `maxCredits` + 24h 有效期），且传入 `--execute` 才会真正点生成。首跑默认启用 `firstRunSmokeOnly`（3 积分 360p 3s ×1 最小成本验证链路）。

---

## 四、标准四步操作流（macOS / Windows / Linux 通用）

```bash
# 1. 从 kelip-edit 产出的 plan.resolved.json 筛选合格镜头（过滤 30 类代码可做项）
node <技能目录>/scripts/flow-media.mjs jobs build --home <工作目录>/_flow --project <项目名>

# 2. 本地估算、降档与额度分配（--smoke 可封顶 3 积分试跑）
node <技能目录>/scripts/flow-media.mjs plan --home <工作目录>/_flow --project <项目名>

# 3. 只读 UI 报价核对与余额校准（0 积分）
node <技能目录>/scripts/flow-media.mjs preflight --home <工作目录>/_flow --project <项目名> --plan <planId>

# 4. 本人确认预算后签发审批并执行（不加 --execute 仅干跑）
node <技能目录>/scripts/flow-media.mjs approve --home <工作目录>/_flow --project <项目名> --plan <planId> --max-credits <上限> --by 本人
node <技能目录>/scripts/flow-media.mjs run --home <工作目录>/_flow --project <项目名> --plan <planId> --execute
```

- **崩溃恢复**：若等待或下载中途断网，绝不重复点生成；使用 `run --resume <runId>` 回到同一 `(jobId, attempt)` 项目认领已有素材并核对扣费。
- **唯一定量账本**：每次点击与实扣全部追加写入 `<工作目录>/_flow/ledger.jsonl`（严格 append-only），可通过 `flow-media.mjs ledger` 按月或按周期对账。

---

## 五、全分辨率 + 3–4× 局部裁剪质检（QC 门禁）

遵循视觉验收铁律，**禁止仅凭缩略图直接放行**，未通过 QC 的素材 `usable` 恒为 `false`：

```bash
# 1. 抽取 8 张全分辨率原图（不缩放）+ 场景切换帧 + 定位用 contact 图
node <技能目录>/scripts/flow-media.mjs qc --home <工作目录>/_flow --project <项目名> --asset <assetId>

# 2. 对可疑区（文字/手部/边缘/主体纹理）做 3–4× 局部放大裁剪并亲眼看图复核
node <技能目录>/scripts/flow-media.mjs qc --home <工作目录>/_flow --project <项目名> --asset <assetId> --crop auto
# 或指定帧与坐标：--crop "f01:200,110,160,90:3;f08:200,110,160,90:3"

# 3. 核验无文字/水印/畸形后放行（未做裁剪时 pass 会被 FLOW_QC_INCOMPLETE 拦截）
node <技能目录>/scripts/flow-media.mjs qc --home <工作目录>/_flow --project <项目名> --asset <assetId> --verdict pass --reviewed-by 本人
```

---

## 六、与视频产线及导演门禁衔接

- **`kelip-edit`**：规划 AI 生成空镜事件时使用素材类型枚举 `MK.AIV`（AI 生成视频）与 `producible: "PR.GEN"`，写入 `asset.flow` 后由 `flow-media.mjs jobs build` 接管。
- **`director-cut-studio`**：分镜清单中 `visual_route: "optional_gen_media"` 须带合法 `beat_id`（命中该结构允许 `optional_gen_media` 的节拍，如 `myth-vs-truth-split.common-trap-expose`）、`audio: "muted"` 及 `flow.{jobId,attempt,outputIndex,assetId,approvalId,muted:true}`，通过 `component-gate` 13 项真校验（approval 有效且归属匹配、asset 已登记且 `usable:true` / `qc.verdict:pass` / `audio:muted`、文件与 SHA-256 一致）后方可通过 `plan` 与 `keyframes` 门禁。
- **浏览器自动化与脱敏红线**：运行时护栏自动拦截非白名单域名及 `Upgrade / Buy / Subscribe / Share / Delete` 等危险控件；取证截图自动遮黑账号区，脱敏失败立即删除原图并报 `FLOW_REDACT_FAILED`。真实踩坑复盘见 `references/17-playbook/platforms/google-flow.md`。
