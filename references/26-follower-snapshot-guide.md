# 26 · 多平台粉丝快照采集与看板指南（可选）

> **可选声明**：本能力面向已登录自有内容平台并启用工作台的学员；**安装阶段不预建定时任务、不写死执行时间与账号**，不启用完全不影响底座、知识库与工作台日常使用。
> **本机隐私边界**：所有粉丝数据仅写入你本机工作台 SQLite（`workbench.sqlite`），**不上传、不外发**；严禁编造或猜测数字，不用的平台直接跳过。

## 一、启用前提与支持平台

1. **三个前提**：① 已安装 `ego-lite`（见 `05` / `18` 阶段 3）并由你本人在浏览器里登录自己要采集的平台；② 2.0 本地工作台已安装并可运行；③ 已建好主助理或 `📡社媒运营` Bot。
2. **默认支持 6 个平台家族**（以本地规则为准，未用平台跳过，可用 `followers platforms` 动态核对）：
   - 知乎（`zhihu`）、小红书（`xiaohongshu`）、抖音（`douyin`）、B站（`bilibili`）、视频号（`channels`）、公众号（`wechat_mp`）。
   - 查看本机启用清单（macOS / Linux / Windows 通用）：
     ```bash
     node "<总工作目录>/workbench/bin/wb.mjs" followers platforms
     ```

---

## 二、采集口径与真实性底线

1. **通过 `ego-lite` 读取真实创作者后台页面**：逐个打开你已登录的平台创作者后台，读取页面真实展示的数字（严禁估数、推算或沿用昨日旧数冒充今日）。
2. **字段口径（与工作台 `/api/metrics/followers` 完全一致）**：
   - `platform`（必填）：必须命中 `followers platforms` 返回的平台 ID；
   - `total_followers`（必填）：**非负整数**（`0` 合法，拒绝负数、小数或非数字）；
   - `snapshot_date`（选填）：`YYYY-MM-DD`，省略时默认取东八区（`Asia/Shanghai`）当天日期；
   - `new_followers` / `unfollowed` / `net_change`（均选填）：平台页面**明确提供昨日/当日数值才填，没有就留空（`null` 或不写该键），严禁填 `0` 冒充无数据**；同时提供 `new_followers` 与 `unfollowed` 且省略 `net_change` 时自动计算净增。
3. **幂等与防冲突**：同一 `(platform, snapshot_date)` 跨次重跑会自动覆盖更新（幂等 upsert）；**单次导入文件内若出现重复 `(platform, snapshot_date)` 或任一非法值，整批拒绝写入、零脏数据**。

---

## 三、跨平台 CLI 写入与读回验真（零 Token 暴露）

> 优先用工作台纯 Node CLI 落库——**命令行全程不传、不打印任何密钥或 Token**，macOS / Windows / Linux 语法完全一致（严禁拼 Bash 专属的 `TOKEN="$(...)"` 或 `curl` 管道）。

1. **准备临时 JSON 文件**（例如 `<总工作目录>/tmp/followers-today.json`，UTF-8 编码，支持 `{ "items": [...] }` 或数组 `[...]`；下例数字仅为格式占位）：
   ```json
   {
     "items": [
       { "platform": "xiaohongshu", "total_followers": 1200, "new_followers": 8 },
       { "platform": "wechat_mp", "total_followers": 950, "new_followers": 12, "unfollowed": 2 }
     ]
   }
   ```
2. **批量导入本地工作台**：
   ```bash
   node "<总工作目录>/workbench/bin/wb.mjs" followers import --file "<临时JSON路径>" --by social_ops
   ```
   - 单平台补录（例如某平台重登后单独补录）可直接跑：
     ```bash
     node "<总工作目录>/workbench/bin/wb.mjs" followers record --platform zhihu --total 300 --new 5 --by social_ops
     ```
3. **写入后立刻读回验真（与工作台首页「粉丝增长」看板同源，无重复存储）**：
   ```bash
   node "<总工作目录>/workbench/bin/wb.mjs" followers overview
   ```
   - 打开工作台网页首页，即可在「粉丝增长」看板直接查看总粉丝、昨日新增/取关/净增与近 7 日汇总（只读走现有 `/api/overview`，无需额外配置）。
   - （可选）若你已启用工作台心跳看门狗，任务成功后可追加一次 `node "<总工作目录>/workbench/bin/wb.mjs" heartbeat mark --slug <自定义slug> --owner social_ops --status ok` 留痕；未启用可跳过。

---

## 四、掉登录与异常处理规则

- **单平台失败不阻塞其余平台**：若某平台跳转登录页、验证码拦截或页面改版读不到真实数字，**跳过该平台写入（绝不写 0 或旧数）**，继续完成其余已登录平台的采集与入库。
- **只报异常平台**：向你汇报「成功入库 N 个平台；以下平台异常未写入（原因：掉登录/页面异常），请你用 `ego-lite` 重新登录后回复我补录」。
- **重登后补录**：你在 `ego-lite` 扫码重登该平台后，让 Bot 单独抓该平台并用 `wb.mjs followers record` 或重跑 `import` 补齐（同日幂等覆盖，不重复计行）。

---

## 五、按需创建「每日粉丝快照」定时任务（不预建）

> **建前说明**：等你在 `ego-lite` 登录好自己要采集的平台后，再发一次给主助理或 `📡社媒运营` 即可。**归属谁就在谁的私聊里以 `target="this_session"` 创建**；时间完全由你决定（下例为每日 `09:00`，可改为 `00:05`、`22:30` 等任意时刻）。

**两行 RFC 5545 `rrule` 示例**（建前替换为你的时间与当前日期）：

```rrule
DTSTART;TZID=Asia/Shanghai:20261216T090000
RRULE:FREQ=DAILY;BYHOUR=9;BYMINUTE=0
```

**一键复制给主助理或 `📡社媒运营` 的创建提示词**：

```text
请帮我在你自己的私聊会话里（target="this_session"）创建一个可选的「每日粉丝快照」定时任务（先确认我已登录哪些平台，执行时间按我指定，例如每日 09:00；不用的平台直接跳过）：
1. 按 <技能目录>/references/26-follower-snapshot-guide.md 执行，先核对我在 ego-lite 里已登录的平台（支持知乎/小红书/抖音/B站/视频号/公众号，未用跳过）。
2. 逐个打开已登录平台的创作者后台，只采集页面真实展示的总粉丝数（必填非负整数）；新增/取关/净增有明确数字才填，没有一律留空，严禁编造或用 0 冒充。
3. 写成本机临时 UTF-8 JSON 文件，调用跨平台纯 Node CLI 写入本地工作台（全程不暴露任何 Token，不用 Bash 专属语法）：
   node "<总工作目录>/workbench/bin/wb.mjs" followers import --file "<临时JSON路径>" --by social_ops
4. 立刻运行读回验真：
   node "<总工作目录>/workbench/bin/wb.mjs" followers overview
5. 汇报口径：全部成功时只简报「已更新 N 个平台粉丝快照，可在工作台粉丝增长看板查看」；若个别平台掉登录或抓取失败，跳过写入并只列出异常平台与原因，等我重登后单独补录。
6. 建完定时任务后调用 schedule_list 回读验真，确认两行 rrule、归属会话与启用状态无误。
```
