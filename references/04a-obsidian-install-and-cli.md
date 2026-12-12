# 04a · Obsidian 与命令行安装

## 一、装 Obsidian（Windows 记得改盘）

1. 官网下载对应系统安装包。
2. **Windows：安装路径把 `C:\...` 改成 `D:\...`。**
3. 首次打开若提示创建仓库，先跳过（下一步我们自己建）。

## 二、Vault 命名规范（很重要）

- 推荐英文名：`MyAIKB` / `PersonalKB` / `SecondBrain`，正则 `^[A-Za-z][A-Za-z0-9_-]{1,31}$`。
- **库根目录禁止中文和空格**。原因：命令行转义、PowerShell 编码、Git 与数据库路径都会踩坑。
- **库内所有笔记标题与正文完全支持中文，不受影响**——只有根目录路径要英文。

## 三、🔴 禁止放在同步盘

`iCloud Drive` / `OneDrive` / `坚果云` / `Dropbox` 一律不行。多设备同时写会冲突，**毁库第一名**。

`probe` 会自动拦截这些路径并给出警告。若已建在同步盘里，现在搬走（搬完重开仓库），别等出问题。

## 四、装 Obsidian 命令行（可选但推荐）

命令行让你和 AI 都能直接读写仓库。

| 平台 | 装法 | 验证 |
|---|---|---|
| macOS | 装桌面版通常自带；没有就软链到 PATH | `obsidian version` |
| Windows | 用安装目录里的 `Obsidian.com`（**不是 `Obsidian.exe`**） | `obsidian version` |
| Linux | 官方自 v1.12.4+ 支持命令行，注册后落 `~/.local/bin/obsidian` | `obsidian version` |

**Linux 说明**：官方自 **v1.12.4+ 支持命令行**，注册后落 `~/.local/bin/obsidian`。包形**优先 `.deb` 或 AppImage，明确避坑 Flatpak**（沙箱会阻断外部命令行与脚本访问仓库）；具体选型、AppImage 沙箱报错处理、无桌面服务器的降级策略，**只读 `references/09-windows-linux-ops-guide.md`**。若 `obsidian version` 仍不可用 → 降级纯文件读写：AI 用普通文件工具读写 Markdown，建目录、写笔记、双链照旧，只是拿不到实时反链与元数据查询。

## 五、命令行五个实测坑（写进骨头里）

1. **版本用 `obsidian version`**，不是 `obsidian --version`。
2. **失败也会返回 `exit 0`**：命令出错时退出码仍是 0，**必须解析输出文本**才能判断成败。
3. **正文 > 4 KB 不要用 `content=`** 直接塞参数，改为写文件（避免参数长度与转义问题）。
4. **Windows 调 `Obsidian.com`**；`Obsidian.exe` 不打印输出，会让人以为没反应。
5. **仓库名要指定**：多仓库时命令默认打到当前打开的仓库，脚本里必须显式指定目标仓库名。

自检一行（能列出仓库与路径才算通）：
```bash
obsidian vaults verbose
```

## 六、推荐装 ego-lite 浏览器（Agent 友好）

- 官方地址：`https://lite.ego.app/`
- 适合要网页自动化、多平台草稿预填、收藏夹采集、让 AI 协助操作网页的人。
- **Windows 同样装到非 C 盘。**
- 装了它就可以在里面直接安装 Obsidian Web Clipper，日常剪藏与 Agent 协作一个浏览器搞定。

## 七、本步验收清单

- [ ] Obsidian 能打开，创建了一个**英文名、纯本地路径**的仓库
- [ ] 仓库路径不在 iCloud / OneDrive / 坚果云 / Dropbox 里
- [ ] 若装了命令行：`obsidian version` 有版本号输出
- [ ] 若装了命令行：`obsidian vaults verbose` 能列出自建仓库且路径正确
- [ ] 若命令行不可用：已明确告知「降级为纯文件读写」，且用户接受
- [ ] （可选）ego-lite 已装且不在系统盘

## 八、常见岔子

| 现象 | 处理 |
|---|---|
| 命令没输出但没报错 | 先看是不是 `Obsidian.exe`（改用 `Obsidian.com`），再看输出文本 |
| 命令说找不到仓库 | 显式指定仓库名；确认 Obsidian 客户端正在运行 |
| 笔记建到别的仓库去了 | 命令会打当前活动仓库，脚本里一律显式指定 |
| 仓库打不开、文件冲突提示 | 大概率在同步盘里，搬出同步盘 |
