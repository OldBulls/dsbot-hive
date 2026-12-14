# DS Bot 运行时环境差异：密钥与 CLI

> 依据：2026-12-15 实测，两个 Bot 用同一个密钥拿到不同结果。

---

## 一、现象：同一个密钥，不同 Bot 会话不一样

| Bot | 宿主 | `$DSH_SECRET_<工作台Bot密钥>` | curl 工作台接口 |
|---|---|---|---|
| 十一 | 云端 API | ✅ 可用 | 200 |
| 💡增长策划 | 切到 Antigravity 后 | ❌ **没注入** | 401 `Missing Bearer token` |

而 `list_secrets` 里明明有这条密钥。

---

## 二、结论

**不要假设 `$DSH_SECRET_*` 在任何 Bot 会话里都存在。**

可用性可能随这些变化：
- Bot 跑在云端 API 还是本地 CLI
- 切换运行引擎（会开新段）
- 宿主重启、新开段

`list_secrets` 证明「密钥存在」，**不等于**「当前 shell 能拿到」。

---

## 三、定时任务的正确写法

**优先用本地 CLI，不要绕 HTTP。**

| 方式 | 依赖 | 推荐 |
|---|---|---|
| `node bin/wb.mjs ...`（本地 CLI） | 只需要文件系统和 Node | ✅ 首选 |
| `curl` + `$DSH_SECRET_*` | 密钥注入 + 服务在跑 + 端口对 | ⚠️ 备选 |

定时任务本来就在本机跑，走本地 CLI 更稳，少两个失败点。

---

## 四、排查步骤

curl 报 `401 Missing Bearer token` 时：

1. `echo ${#DSH_SECRET_<工作台Bot密钥>}` —— 只看长度，不打印值
2. 长度为 `0` → 环境没注入，**改用本地 CLI**
3. 长度正常 → 检查 `X-Bot-Name` 是否为**英文**（中文会 403 `Unknown or disallowed X-Bot-Name`）

其他常见错误：

| 错误码 | 原因 |
|---|---|
| `401 Missing Bearer token` | 密钥没注入 |
| `403 Unknown or disallowed X-Bot-Name` | 用了中文 Bot 名，要英文（如 `shiyi`） |
| `400 Idempotency-Key header is required` | Bot 写接口缺幂等键 |
| `428 PRECONDITION_REQUIRED` | 缺 `If-Match` 版本号 |
| `401 Bearer token is not accepted on browser API routes` | 走错路由，浏览器接口不认 Bearer，要用 `/api/bot/*` |
