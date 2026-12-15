# AI Team Workbench (`ai-team-workbench-shell 2.0.0`)

2.0 通用内容与协作工作台母版：零外部依赖（纯 ESM Node 22.19+ + 原生 `node:sqlite` + 原生 `node:http` + 零 CDN 前端），默认监听 `127.0.0.1:8788`（可在 `user/workbench.json` 配置）。

## 核心特性

- **六大模块视图**：作战总览、日/周/月排期日历、作品管理与确定性合规门禁、知识库灵感池与复盘回流（适配器支持本地 Obsidian / HTTP 知识库 / 无库降级）、问答与线索箱、通道与运维面板。
- **生产闭环接口**：支持 `GET /api/works/production-queue?undispatched=1` 与 `POST /api/works/:id/dispatch` 幂等派单、以及 `bin/wb.mjs inspiration auto-pick` 自动选题。
- **零自动发布能力**：不包含任何向公域平台自动点击发布/投稿/发表的端点，最终发布始终由人工审核点击。
- **全栈安全**：Host/Origin/Sec-Fetch-Site 防 DNS Rebinding、三级鉴权（`admin`/`readonly`/`bot`）、`?key=` 仅接受 5 分钟单次一次性登录票据（`wb keys login-ticket`）、静态素材 `realpath` 白名单、富文本 `iframe sandbox=""` 隔离预览。

## 常用命令

```bash
# 1. 初始化数据目录与三套密钥（仅打印一次，请勿将长期密钥放入 URL）
node bin/wb.mjs init

# 2. 启动工作台服务（默认读取 WB_HOME 或当前目录配置）
npm start

# 3. 批量运行合规门禁
node bin/wb.mjs check --all

# 4. 生成一次性登录链接（5 分钟有效、单次作废）
node bin/wb.mjs keys login-ticket --role admin
node bin/wb.mjs keys login-ticket --role readonly

# 5. 从知识库灵感池自动精选转选题
node bin/wb.mjs inspiration auto-pick --limit 2 --plan-date YYYY-MM-DD

# 6. 运行全量单元测试与安全红线门禁
npm test
```

## 远程只读访问建议

本服务默认强制校验 `Host` 仅允许 `127.0.0.1` / `localhost`（端口按配置）。如需手机或局域网外安全访问，请优先使用 SSH 端口转发或配置 `allowed_hosts` 配合受信任 HTTPS 反代：

```bash
ssh -L 8788:127.0.0.1:8788 <user>@<host>
```
