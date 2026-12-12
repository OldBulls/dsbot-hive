# 通用协作工作台母版（workbench-shell）

一套**零第三方依赖、Node 22+ 原生可独立启动**的个人与团队协作工作台母版，桌面端与移动端共用同一份 HTML / CSS / JS，内置五档折叠屏与全屏 PWA 适配、热插拔业务模块槽位、5 种通用视图积木及本地安全外壳。

## 核心架构

1. **4 个固定通用底座**：`总览`、`知识库`、`团队与定时`、`运维`，永不随业务增删失效。
2. **热插拔业务空间**：自动读取 `.workbench/modules/*.json`。
   - 活跃业务模块 `< 3` 个：直接在顶栏并列展开。
   - 活跃业务模块 `>= 3` 个：顶栏自动收口为「我的业务空间」入口，避免挤爆窄屏导航。
   - 业务归档时将 `status` 改为 `archived` 或移走 JSON，界面优雅隐藏零死链。
3. **5 种通用视图积木**：`board`（看板墙）、`list`（编辑清单）、`calendar`（日历时间轴）、`metrics`（指标趋势卡）、`form`（表单审批）。
4. **后台指纹静默自同步**：`src/lib/auto-sync.mjs` 每 5 分钟核对模块目录文件指纹，变更后静默更新数据版本号。

## 安全与前端红线

- 默认仅监听 `127.0.0.1` 单回环，手机远程访问配合 Tailscale Serve 私有 HTTPS 与 `WORKBENCH_ALLOWED_HOSTS` 白名单。
- 严格 CSP、Host/Origin 校验、Android 全屏 PWA 顶层无参导航放行。
- 静态服务强制扩展名白名单、路径防穿越、`Cache-Control: no-cache` + 强 `ETag` / `304`。
- `sw.js` 仅缓存 5 份中性几何图标，严禁缓存 HTML 或任何接口数据。
- 前端严格零 `innerHTML`、零 `.style.`、零静态 `style=`、零外链、顶层裸露 `:hover` 为 0、全简体中文状态标签。

## 快速启动

```bash
cd templates/workbench-shell
PORT=8788 node src/server.mjs
```

启动后在浏览器打开 `http://127.0.0.1:8788`。如需自定义模块目录，可设置环境变量 `WORKBENCH_MODULES_DIR`。
