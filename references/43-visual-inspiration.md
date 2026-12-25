# 43 · 视觉灵感六库（`visual-inspiration`，随包只读按需启用）

> **定位与边界**：`visual-inspiration`（MIT，随 `dsbot-hive 2.20.0` 置于 `templates/visual-inspiration/`）为纯确定性视觉方法检索、六源授权门禁与个人方法积累模块；**不安装外部模型、零第三方 npm 依赖、零默认联网、零账号/Cookie 采集**。未触发明确视觉参考或素材需求时，由 `templates/skill-orchestrator/scripts/visual-stage.mjs` 自动跳过，不影响写稿、改错、编码或日常底座流程。

---

## 一、运行前提与离线 CLI 入口

- **运行时门槛**：Node.js **`>= 22.19`**（使用内置 `node:sqlite` `DatabaseSync` 持久化个人积累库；低版本仅可运行纯离线无库查询）。
- **随包加载与指纹校验**：已纳入 `SKILL.lock.bundledSkills`（11 文件 MIT 指纹校验，经 `scripts/lib/bundled-visual.mjs` 与 `scripts/skill-guard.mjs --self-check` 核验）；可通过 `skill-router.mjs --load bundled:visual-inspiration` 按需载入，绝不覆盖用户自建的 `~/.agents/skills/visual-inspiration`。
- **离线词扩展命令（纯确定性、零写盘、零网络）**：
  ```bash
  node <技能目录>/templates/visual-inspiration/scripts/visual-inspiration.mjs expand-query "海报 配色"
  ```
- **API 入口（供宿主/编排层调用）**：`templates/visual-inspiration/scripts/visual-inspiration.mjs` 导出 `expandQuery`、`search`、`dedupe`、`rightsGate`、`reuse`、`analyzeSixLibs`、`recordEvent`；所有生图需求经 `scripts/image-request.mjs` 转为 `{ policy: "subscription-only", executable: false }` 交由 `scripts/probe-image-gen.mjs` + `scripts/imagegen-route.mjs` 统一核验订阅会员，严禁模块内偷调按量生图 API。

---

## 二、六大原创方法库（S1–S6）与底座锚点

`templates/visual-inspiration/references/methods.json` 内置 6 条 100% 第一方 MIT 原创种子方法，并由 `scripts/methods.mjs` `derive(kind, fields)` 强制数值与几何不变量校验：

| 编号 | 类别 | 种子方法 | 确定性门禁要点 | 关联组件库真源锚点（`anchors.json`） |
| :---: | --- | --- | --- | --- |
| `S1` | 配色 | 雨后票据 | WCAG 对比度 `>= 4.5`，强调色面积 `2–12%`，三色面积和恒等于 `100` | `dual-state-compare` |
| `S2` | 构图 | 右侧证据窗 | 百分比矩形坐标系互不相交，焦点落入证据框并守左右安全边 | `evidence-quote-card` |
| `S3` | 排版 | 一句一格 | `1080×1920` 6 列网格，行高按 `8px` 基线向上取整，禁压扁字宽 | `clean-chapter-divider` |
| `S4` | 动效 | 核对落点 | `30fps` 三段确定性帧区间 + 末态静止停留 + `reduced-motion` 静帧 | `step-checklist-tick` |
| `S5` | 镜头 | 找到开关 | 景别切点与词锚帧级对齐，最大推近倍率 `1.15`，禁遮字幕与隐私 | `capture-zoom-cursor-cue`、`shotcard:cursor-flyover`、`product-ab-roll-60s-beat-cut` |
| `S6` | 提示词 | 雨后工作台 | 仅受控变量与返工项替换，拒自由拼接、商标、人脸与假截图指令 | `interface-spotlight-focus`、`shotcard:depth-layer-moves` |

---

## 三、六大来源商用合规红线与浏览兜底

`templates/visual-inspiration/references/source-adapters.json` 严格区分「灵感线索（`usable: false`）」与「可用授权素材（`usable: true`）」：

1. **`pinterest-public-ref`**（灵感首选，素材轨禁入）：仅当 `intent === "inspiration_only"`、`host.online === true` 且全部分词命中 `host.publicWords` 白名单时拼装公开搜索 URL（标 `仅线索`），**模块本身零发包、零 Cookie、零抓图**；若本机已装 `ego-lite` 可由用户主动在浏览器中浏览参考，未装时完全离线退回 `S1–S6` 原创方法库不阻断。
2. **`pinterest-oauth-own-boards`**：因条款与撤权边界未核准，代码层保持**硬关闭**，不索取任何 OAuth 凭据。
3. **`open-color-mit`** / **`openverse-cc0`** / **`wikimedia-commons-open`**：本地色板须由宿主提供已核版本与 MIT 声明；Openverse / Wikimedia 仅接受标准公开详情页作 `usable: false` 线索（剥离一切带 token/签名私链），禁止按域名批量认定可商用。
4. **`local-authorized-assets`**（唯一可用素材通道）：由宿主逐件提供二进制 `Buffer` 与 `proof` 凭证，强校验 SHA-256、绑定摘要、授权时间窗、冲突标记与必填署名；使用前 `rightsGate`/`reuse` 按原查询重核权限与 `selection` 哈希，撤权或过期立即返回 `status: "denied"`，绝不自动替选。

---

## 四、个人方法库外置隔离与工作流串联

- **个人库绝不写进技能安装树**：`templates/visual-inspiration/scripts/schema.sql` 定义 SQLite `STRICT` 表（按 `(owner, space)` 隔离）；宿主须在安装树外私密目录（经 `scripts/lib/private-fs.mjs` 施加 `0700/0600` 或 Windows 受保护单用户 DACL）打开连接后注入 `host.db`。升级或补漏不触碰个人库，`withdraw` 停用的方法谱系绝不会因升级复活。
- **阶段编排联动**：
  - 网页/落地页找参考：`finesse-brief` → **`visual-inspiration`** → `finesse-ui`（配合[分册 42](42-motion-design-references.md)查站）；
  - 封面/海报/插图找参考：**`visual-inspiration`** → `baoyu-cover-image` / `baoyu-article-illustrator`；
  - 视频/口播找镜头与动效参考：`director-cut-studio` → **`visual-inspiration`** → `kelip-edit`；
  - 纯改稿、查错别字、写代码或用户明确说「不要找参考 / 跳过视觉灵感」时自动跳过并保留原任务。
