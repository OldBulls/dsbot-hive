# 04b · 目录骨架、剪藏配置与「讲目录」环节

## 一、建骨架（推荐一键脚本，照抄不增不减）

2.0 推荐直接运行 `node <技能目录>/scripts/init-kb-vault.mjs --vault <总工作目录>/kb --bind-workbench <总工作目录>/workbench` 一键铺齐主库骨架、私密库、`.obsidian` 预设、`cn-folders.css`、`知识库总览.base`、`web-clipper-default.json` 并自动回绑工作台；手动操作则把 `templates/vault-skeleton/` 整个目录内容复制进新仓库根目录。目标结构：

```text
00_Inbox/            _Conflicts/  待审/
10_Wiki/             _Proposed/  Concepts/  Digests/  Entities/
20_Projects/         _template/
30_Sources/          bilibili/  douyin/  web/  wechat/  xiaohongshu/
90_System/           Protocols/  Templates/
95_Deprecated/
assets/
.gitignore
00. 顶层：索引与导航.md
```

**验收逐项打勾（16 个二级目录各有 `.gitkeep`）**

- [ ] `00_Inbox/_Conflicts`、`00_Inbox/待审`
- [ ] `10_Wiki/_Proposed`、`Concepts`、`Digests`、`Entities`
- [ ] `20_Projects/_template`
- [ ] `30_Sources/bilibili`、`douyin`、`web`、`wechat`、`xiaohongshu`
- [ ] `90_System/Protocols`、`90_System/Templates`
- [ ] `95_Deprecated`、`assets`
- [ ] 根目录有 `.gitignore` 与 `00. 顶层：索引与导航.md`

## 二、防呆：清理走错的剪藏目录

如果装剪藏插件之前误触发过默认设置，仓库里可能出现 `Clippings/`、`Web Clippings/` 之类的目录。

1. 确认里面的文件都是网页剪藏 → 全部移动到 `00_Inbox/`。
2. 删掉空的 `Clippings/` 目录。
3. 记一句：**所有剪藏只进 `00_Inbox`，不另开目录。**

## 三、Obsidian 客户端设置（中文路径）

| 设置 | 中文路径 | 值 |
|---|---|---|
| 新笔记默认位置 | 设置 → 文件与链接 → 新建笔记的存放位置 | `00_Inbox` |
| 附件默认位置 | 设置 → 文件与链接 → 新附件的默认位置 | `assets`（或「与笔记同目录」） |
| 附件子文件夹 | 设置 → 文件与链接 → 附件文件夹路径 | `assets` |
| 模板目录 | 设置 → 模板 → 模板文件夹 | `90_System/Templates` |
| 回收站 | 设置 → 文件与链接 → 删除的文件 | 移到 Obsidian 回收站（别设永久删除） |

改完让用户点一下新建笔记，确认笔记确实落在 `00_Inbox`。

### 目录树中文显示（`obsidian-cn-folders.css`）

**底层文件夹名保持英文（脚本、Git、跨端才稳），只把界面文字换成中文。**

1. 把 `templates/obsidian-cn-folders.css` 复制到 `<Vault>/.obsidian/snippets/`，文件名叫 `cn-folders.css`。
2. Obsidian → **设置 → 外观 → CSS 代码片段** → 点刷新 → 打开 `cn-folders` 开关。
3. 看左侧目录树：`00_Inbox` 显示成「00 收件箱」、`00_Inbox/_Conflicts` 显示成「冲突待查」，底层仍是英文。
4. 不想用了直接关开关，**不会改任何目录名**。

> 若用 `templates/obsidian-preset/` 覆盖 `.obsidian/`，`appearance.json` 里已带 `enabledCssSnippets: ["cn-folders"]`，只需把 snippet 文件放进去。

## 四、Web Clipper 一键导入

### 1. 装扩展（双轨：商店优先，离线兜底）

| 渠道 | 地址 |
|---|---|
| **Edge 加载项商店（国内可直连，首选）** | `https://microsoftedge.microsoft.com/addons/detail/obsidian-web-clipper/eigdjhmgnaaeaonimdklocfekkaanfme` |
| Chrome 商店 | `https://chromewebstore.google.com/detail/obsidian-web-clipper/cnjifjpddelmedmihgijeibhnjfabmlf` |
| 离线兜底（商店打不开时） | 官方 GitHub Releases 锁定 **`v1.8.6`**，文件 `obsidian-web-clipper-1.8.6-chrome.zip`，`sha256: 45cce91f174eabb9e71f4392104e6ec700952c3e16f440da56a64ba191b884ef` |

- 离线包装法：扩展页开「开发者模式」→「加载解压缩的扩展」→ 选解压目录。
- **装前必须核对 sha256**（`shasum -a 256` 或 `certutil -hashfile <文件> SHA256`），不一致立即停。
- 本 Skill **不打包扩展二进制**，只给官方来源与校验值。

### 2. 导入模板并核对

1. 打开扩展 → 设置 → 模板 → 导入 → 选 `templates/web-clipper-default.json`。
2. 核对四项（模板已写死）：
   - 文件名格式：`{{date|date:"YYYYMMDD"}}-{{title|safe_name}}`（**`safe_name` 防 Windows 非法字符**）
   - 路径：`00_Inbox`；仓库：`MyAIKB`（改成自己的库名）；标签：`clippings`
3. 实测：随便剪一个网页 → 回 Obsidian 确认落在 `00_Inbox`，frontmatter 有 `source` 与 `tags`。

> 用 ego-lite 浏览器时直接在里面装同一个扩展，剪藏与 AI 自动化共用。

### 3. 项目文档一律走 `better-notes`

在 `20_Projects/` 新建或整理项目时，**默认调用 `better-notes`**，不要临时发明目录结构：

- 每个项目一个短英文名目录，里面固定 `00. 顶层：<项目>总览.md` 当索引；
- 细节按 `10` / `20` / `30` / `90` 编号拆成分册，入口只放目录与双链；
- **单篇超过 400 行或 12,000 字符必须再拆**，防止本地 CLI 读入口时被截断；
- 模板见 `templates/vault-skeleton/90_System/Templates/项目总览-better-notes分册模板.md`，规则见同目录 `Protocols/长文分册协议.md`。

## 五、必须带用户走一遍：七大目录讲解口径

> 仓库里的 `00. 顶层：索引与导航.md` 已写全文字版；这里给**口头讲解口径**，一条一条念给用户听。

| 目录 | 一句话 | 人机分工 | 最容易犯的错 |
|---|---|---|---|
| `00_Inbox` | 玄关：什么没想好就先扔这 | 人只负责扔，AI 定期分拣 | 堆成垃圾场，两周不动 |
| `10_Wiki` | 长期资产库：概念 / 实体 / 消化卡 | AI 写提案区与受控块，**人定稿** | 让 AI 直接改写定稿正文 |
| `20_Projects` | 一项目一房间，绝不串台 | 人可随时改；AI 改前必先读该项目的 `00. 顶层` | 项目名用中文/空格；跨项目复制粘贴 |
| `30_Sources` | 物证室：原始素材与转写底稿 | AI 可写入新素材，**谁都不在原稿上手改** | 把大视频大音频塞进来 |
| `90_System` | 规矩本：模板与给 AI 的协议 | 主要人维护，AI 只读 | 手滑删掉协议文件 |
| `95_Deprecated` | 历史档案：过时内容移进来 | AI 归档并补双链，人判断是否真废 | 直接删除历史笔记 |
| `assets` | 相册：只放小图片 | 自动落 | 把几百 MB 视频拖进来 |

**讲解要点补三句：**
1. 随手扔的就是 `00_Inbox`，别在选择目录上浪费生命。
2. `10_Wiki` 里你手写的段落，AI 不许改；它有想法只能放 `10_Wiki/_Proposed/`。
3. 任何「过时」的东西都移进 `95_Deprecated` 并写一句为什么废，**永不删除**。

## 六、私密库 `<VaultName>_Private`（装完必须逐项讲明）

**位置**：与主库**平级**的独立文件夹（主库 `D:\MyAIKB` → 私密库 `D:\MyAIKB_Private`），权限锁死本用户独占。

**为什么主库看不到**：故意不建 `.git`、不挂进主库。搜不到 = 物理隔离生效，不是装错。

**怎么打开**：Obsidian 左下角点当前仓库名 → `管理仓库…` → `打开本地文件夹作为仓库` → 选 `<VaultName>_Private` → 以独立窗口打开。

**内部目录**

| 目录 | 放什么 |
|---|---|
| `00. 顶层：私密库索引.md` | 总览 |
| `10_Wiki/Me/` | 个人画像与偏好 |
| `10_Wiki/Digests/` | 私密消化卡 |
| `40_Lifelog/Daily/` | 每日时间线 |
| `40_Lifelog/SmartGlasses/` | 智能眼镜片段 |
| `40_Lifelog/Voice/` | 录音笔转写 |
| `40_Lifelog/AndroidChats/` | 手机聊天记录导出 |

**三条安全铁律（必须让用户复述一遍）**

1. **绝不开云盘同步**：禁止将该目录放进任何第三方同步网盘或关联 Git 远端；日常只走本机系统盘加密 + 本机备份目录（`~/.dsbot-hive/backups/`，可选 `restic` 加密或日后加异地副本）。
2. **绝不连 Web Clipper**：日常剪藏一律只进主库 `00_Inbox`。
3. **默认全员 Bot 物理禁读**：仅主助理与知识管家在你明确授权 + 签发短期一次性票据后可临时读取，且每次记审计日志。

## 七、本步验收清单

- [ ] 16 个二级目录齐全，且有 `00. 顶层：索引与导航.md`
- [ ] 没有多余的 `Clippings/` 类目录
- [ ] 新建笔记落在 `00_Inbox`，附件落 `assets`
- [ ] 剪藏模板已导入并实测成功一次
- [ ] 七大目录已逐条讲完，用户能说出 `00_Inbox` 与 `10_Wiki` 的区别
- [ ] 私密库已讲明位置、打开方式、内部目录与**三条铁律**（并让用户复述）
