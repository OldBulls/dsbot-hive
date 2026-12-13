# 通用协作工作台母版（workbench-shell）

一套**零第三方依赖、Node 22+ 原生可独立启动**的个人与团队协作工作台母版，桌面端与移动端共用同一份 HTML / CSS / JS，内置五档折叠屏与全屏 PWA 适配、热插拔业务模块槽位、5 种通用视图积木、通用组件层与本地安全外壳。

## 核心架构

1. **4 个固定通用底座**：`总览`、`知识库`、`团队与定时`、`运维`，永不随业务增删失效。
2. **热插拔业务空间**：自动读取 `.workbench/modules/*.json`。
   - 活跃业务模块 `< 3` 个：直接在顶栏并列展开。
   - 活跃业务模块 `>= 3` 个：顶栏自动收口为「我的业务空间」入口，避免挤爆窄屏导航。
   - 业务归档时将 `status` 改为 `archived` 或移走 JSON，界面优雅隐藏零死链。
3. **5 种通用视图积木**：`board`（看板墙）、`list`（编辑清单）、`calendar`（日历时间轴）、`metrics`（指标趋势卡）、`form`（表单审批）。
4. **后台指纹静默自同步**：`src/lib/auto-sync.mjs` 每 5 分钟核对模块目录文件指纹，变更后静默更新数据版本号。

> 只想看效果不想装 Node？直接用同源的静态演示版 `templates/workbench-demo/`（双击 `index.html` 即可）。

## 目录结构（可分发骨架）

```
src/
  config.mjs            配置加载（环境变量 > config.json > 默认值，缺配置也能起）
  db.mjs                内置 node:sqlite 封装 + 迁移执行（含 checksum 防篡改）
  migrations/0001_base.sql  sessions / tickets / idempotency / audit / ops_actions / kv
  server.mjs            组装：配置 → 库 → 审计/鉴权/动作/版本 → 模块注册表 → 路由 → HTTP
  http/
    errors.mjs          统一错误码与中文出口
    guard.mjs           Host 白名单、跨站拦截、Origin/Content-Type、2MiB 体积上限
    auth.mjs            会话 Cookie + CSRF + 一次性登录票据 + 机器客户端 Bearer
    router.mjs          路由内核（业务路由外置）+ 登录三件套
    static.mjs          静态资源与 PWA（扩展名白名单、强 ETag、no-cache）
  lib/
    hash / time / ulid / log / audit / actions / data-version / auto-sync / module-registry
  routes/example.mjs    业务路由注册表的最小样板（照它新增自己的接口）
public/
  tokens.css            设计 token 可变层（颜色 / 圆角五档 / 间距 / 字号 / 阴影 / 明暗 / 断点）
  app.css               选择器与布局，只引用 var(--token)
  shell.js              外壳与导航（业务页面从这里挂）
  components/           通用组件层，可单独引入到任何业务页面
    dom.js              el() 节点工厂（零 HTML 字符串注入）
    tabbar.js           顶部入口条：可配置 label/route/icon/徽标 + 激活胶囊 + 吸附跟随
    pager.js            分页（1 页隐藏、翻页回列表顶部）
    help.js             说明气泡 + 标题问号（问号紧跟标题文字）
    cover.js            封面四套版式 + 配置化平台比例
    poster.js           海报墙（纯 CSS 瀑布流）
    chip.js             状态胶囊 / 徽章（枚举统一翻中文）
    toast.js            单行 Toast
    dialog.js           对话框 + 手机底部抽屉
    states.js           空态 / 错误态 / 骨架屏
    showcase.js         每个组件的最小示例（挂在总览页底部）
test/                   基础设施、组件静态契约、实机冒烟三组单测
```

## 怎么加自己的业务

1. **加接口**：新建 `src/routes/your.mjs` 导出路由数组，在 `src/server.mjs` 里
   `compileRoutes([...createAuthRoutes(), ...exampleRoutes, ...yourRoutes])`。写接口里第一行调
   `ctx.auth.requireBrowserAuth(req, { requireAdmin: true })` 即可获得会话 + CSRF + 角色校验。
2. **加页面空间**：在 `.workbench/modules/` 放一个 JSON（字段见 `example-module.json`），
   用 5 种 `widgets.type` 组合即可，不用改代码。
3. **换品牌**：只改 `public/tokens.css`；不要往 `app.css` 里写死颜色与圆角。
4. **改顶部入口**：`createTabBar({ tabs: [{ id, label, route, icon, badge }] })`，默认六入口见 `components/tabbar.js` 的 `DEFAULT_TABS`，增删改名都只动这个数组。

## 安全与前端红线

- 默认仅监听 `127.0.0.1` 单回环，手机远程访问配合 Tailscale Serve 私有 HTTPS 与 `WORKBENCH_ALLOWED_HOSTS` 白名单。
- 严格 CSP、Host/Origin 校验、Android 全屏 PWA 顶层无参导航放行。
- 静态服务强制扩展名白名单、路径防穿越、`Cache-Control: no-cache` + 强 `ETag` / `304`。
- `sw.js` 仅缓存 5 份中性几何图标，严禁缓存 HTML 或任何接口数据。
- 前端只用 `textContent` / `className` 建节点：零 HTML 字符串注入、零节点内联样式、零外链、顶层裸露 `:hover` 为 0、全简体中文状态标签。
- 密钥只存 sha256；未配置登录密钥时相关入口直接拒绝，不会静默放行成无鉴权可写。

## 快速启动与自检

```bash
cd templates/workbench-shell
node --test test/*.test.mjs   # 29 项单测：基础设施 / 组件契约 / 实机冒烟
PORT=8788 node src/server.mjs
```

启动后在浏览器打开 `http://127.0.0.1:8788`，总览页底部就是组件最小示例区。
如需自定义模块目录，可设置环境变量 `WORKBENCH_MODULES_DIR`；数据库与日志默认落在
`~/.local/share/workbench-shell/`，可用 `WORKBENCH_DB_PATH`、`WORKBENCH_LOG_DIR` 改。


## 合规红线与自动化（都可配置）

### 合规引擎

```js
import { loadLexicon, createEngine } from './src/rules/engine.mjs';
const engine = createEngine({ lexicon: loadLexicon({ rootDir: '.' }) });
engine.check({ title, body, platform });
// → { level: 'red'|'yellow'|'green', hits: [{ rule, line, text, why }], checkedAt }
```

- 词表：默认 `rules/default-lexicon.json`；**只要 `user/lexicon.json` 存在就整份替换默认表**（不合并，避免残留词）。
- 规则三类：`keyword`（关键词）、`regex`（正则）、`checker`（用 `engine.registerChecker(id, fn)` 注册的自定义检查器，可查尺寸、时长等外部条件）。
- 判定：任一 `red` → red；否则任一 `yellow` → yellow；否则 green。引擎不硬编码任何具体词。

### 自动化三段（阈值全在 `config.json`）

```json
{
  "automation": {
    "enabled": true,
    "sampleMilestones": [24, 72],
    "retroAtHours": 72,
    "yellowDowngradeHours": 48,
    "staleSkipDays": 7,
    "tickCron": "every-minute",
    "intervalSec": 60,
    "leaseTtlSec": 90,
    "retroDir": "",
    "retroFilePrefix": "复盘"
  }
}
```

| 配置项 | 作用 | 默认 |
|---|---|---|
| `sampleMilestones` | 发布后第几小时取样（可增减，最多 5 个） | `[24, 72]` |
| `retroAtHours` | 满几小时生成复盘卡 | `72` |
| `yellowDowngradeHours` | 黄灯满几小时降级为「观察中」不再占待办 | `48` |
| `staleSkipDays` | 超过几天还没取到就没意义，标 `skipped_stale` 不补 | `7` |
| `tickCron` / `intervalSec` | 巡检节奏（预设 every-minute / every-5-minutes / every-15-minutes，或用 intervalSec 自定义） | 60 秒 |
| `leaseTtlSec` | 租约 TTL，防止 CLI 与常驻服务同跑 | `90` |
| `retroDir` | 复盘卡落盘目录，空则用 `<WORKBENCH_HOME>/digests` | 空 |

- 幂等键 = 条目 + 阶段（`automation_marks` 主键），重启或双跑都不会重复写；
- 错过补跑按发布时间算；超过 `staleSkipDays` 标过期，**不伪造数据**；
- 无数据时仍落一条「无数据可取样」样本；复盘卡两个取样点都没数据时先写 `status: raw` 的「数据待补」卡，数据到齐后自动补齐；
- 时间判断统一 Asia/Shanghai。

### 只读调度面板

运维页顶部「自动化调度」面板：下次巡检、上次扫描、取样/无数据、补发队列、复盘卡、黄灯降噪、过期跳过、运行状态，以及最近 5 次执行结果。**纯只读**，数据只来自 `workbench_kv` 与 `ops_actions`。

## 升级（只覆盖通用层，业务层不动）

已经装过旧版、又在上面写了业务代码的学员，**不要整目录覆盖**，用增量升级脚本：

```bash
# 发布方：先为新版生成通用层指纹清单（发布包里要有 core-manifest.json）
node scripts/build-manifest.mjs

# 学员：先看计划，再真正执行
node <dsbot-hive>/scripts/upgrade-workbench.mjs --target <你的工作台目录> --package <新版发布目录> --dry-run
node <dsbot-hive>/scripts/upgrade-workbench.mjs --target <你的工作台目录> --package <新版发布目录>
```

**工作台升级只覆盖通用层（后端基础设施、样式 token、通用组件），业务层（`src/routes/`、`src/modules/`、`public/pages/`、`config.json`）与数据一行不动。**
改过的通用文件会被跳过并把新版放进 `.upgrade/conflicts/`；本版删掉的文件移到 `.upgrade/removed/`；升级前自动整目录备份，自检失败自动回滚。
