# 36 · 本地助手读不到知识库、项目或技能怎么办

文件在电脑上能打开，助手却提示“目录不在工作区”或“需要批准”，可能是文件工具或终端沙盒限制了读取范围。
先确认文件确实存在、账号有权访问，再看当前会话用了哪个客户端和配置。只需偶尔看一段内容时，也可以直接导入脱敏片段。

## 第一步，查路径，不修改

装好本地助手和 Node.js 22 或更高版本后，进入底座技能目录，打开终端运行：

```sh
node scripts/local-cli-sandbox.mjs --probe
```

- 脚本不启动任何助手，不调用包管理器，不联网，也不打印现有权限清单或配置正文。输出含本机目录，不要原样发到公开群。
- 先按当前终端的 PATH 顺序找可执行文件，再补查常见安装目录和版本管理器。多个版本会分别列出，同一个真实文件只列一次。结果中的 `onPath` 表示当前终端能否直接找到它。请对照你实际启动的版本。
- 只有配置目录、找不到可执行文件时跳过。不同终端的 PATH 可能不同，请在实际使用的终端重试。
- 知识库取 `<KB_ROOT>`，总工作目录取 `<WORKSPACE>`，项目根取 `<PROJECTS_ROOT>`。命令行参数优先，其次是同名环境变量，最后读底座状态里的 `vaultPath`、`workDir`、`projectsRoot`。没有知识库记录时尝试工作目录下已存在的 `kb`。
- 另查当前用户目录下已存在的 `.agents/skills`、`.claude/skills`、`.codex/skills`、`.dsh/skills`。按真实路径去重，不把整个家目录或磁盘根加入权限。
- 路径没找到时，用下面的参数指定。把尖括号和里面的文字一起替换成真实绝对路径，不需要的参数可省略。

```sh
node scripts/local-cli-sandbox.mjs --dry-run --kb "<KB_ROOT>" --workspace "<WORKSPACE>" --projects "<PROJECTS_ROOT>" --json
```

## 第二步，只问一次，再决定是否写入

助手先列出将修改哪个文件、哪些目录和新增的每条规则，问一次“是否授权按这份清单追加只读权限？”拒绝、未回答或范围不明都停止，其他安装步骤可继续。
目录只读也意味着助手可能看到其下的全部内容。尤其要检查总工作目录是否含其他客户资料、私钥或未公开文档。范围过大就不要应用，手工只批准需要的子目录。

明确同意后，在同一个终端保留预演时的路径参数，把 `--dry-run` 换成 `--apply`。可用 `--cli` 限定单个客户端，先预演同一条命令：

```sh
node scripts/local-cli-sandbox.mjs --cli agy --dry-run
node scripts/local-cli-sandbox.mjs --cli agy --apply
```

不指定客户端时会处理所有可安全追加的配置。`--probe` 或 `--dry-run` 与 `--apply` 同时出现时始终不写。`--json` 只改变输出格式。
保留原有拒绝、每次询问和网络策略。不会开启联网，不增加命令、写入或网址许可，也不会关闭沙盒。原本默认拒绝联网的环境仍然拒绝。已允许的其他权限不会被撤销。

## 不同客户端的处理方式

| 客户端 | 如何核对 |
|---|---|
| Antigravity CLI（agy） | 在 `~/.gemini/antigravity-cli/settings.json` 的 `permissions.allow` 追加 `read_file(<目录绝对路径>)`。目录递归只读，原有拒绝和询问优先。见[权限说明](https://antigravity.google/docs/permissions/?tab=cli)。 |
| Claude Code | 在 `CLAUDE_CONFIG_DIR` 或 `~/.claude` 下的 `settings.json` 中只追加 `permissions.allow` 的 `Read(//绝对路径/**)`。Windows 盘符按 `//c/目录/**` 表示。`permissions.additionalDirectories` 会扩展工作目录，在自动接受编辑时也会影响写入，所以不改。文件工具获准不代表终端沙盒同步放行。见[权限说明](https://code.claude.com/docs/en/permissions)。 |
| Codex | 手工检查 `CODEX_HOME` 或 `~/.codex` 下的 `config.toml`。支持权限配置的版本，在**正在使用**的 `[permissions.<名称>.filesystem]` 下为具体绝对路径设 `"read"`。旧版、受管或已有拒绝时先请管理员核对。见[权限配置](https://developers.openai.com/codex/permissions)。 |
| OpenCode | 手工核对用户目录 `~/.config/opencode` 和项目的 JSON 或 JSONC。旧版 `permission.read` 与新版 `permissions` 规则不同。外部目录还受 `external_directory` 控制，不要把整个外部目录改成允许。只看不清写入边界时保留询问。见[权限说明](https://opencode.ai/docs/permissions)。 |
| Gemini CLI | 手工检查 `~/.gemini/settings.json` 的 `tools.sandbox`。支持挂载的容器可按[沙盒文档](https://geminicli.com/docs/cli/sandbox/)为单个目录设置 `SANDBOX_MOUNTS` 的 `ro` 挂载，保留原挂载和网络限制。普通工作区扩展不保证只读。 |
| Grok 与其他版本 | 用本机帮助核对当前沙盒、配置来源和管理员规则。没有明确的目录只读选项就逐次确认或导入脱敏副本。 |

## 第三步，核验与撤销

1. 写入前先在配置同目录保存带随机后缀的备份，备份也可能含敏感配置，请妥善保管。重复运行不会添加重复项或重复备份。
2. 配置缺失、格式损坏、重复键、权限结构异常、配置为链接或位于用户主目录以外时不自动写。多个客户端独立处理，逐项看结果。手工修复前先确认配置来源。
3. 重开助手会话，试读一份已授权的无敏感内容笔记。仍被拒绝就检查组织策略、项目覆盖、链接实际位置和终端沙盒，不扩大权限。
4. 再次预演，已添加的目录应显示无需修改。撤销时只删除本次新增的读取项；确认之后没有其他改动，才可用对应备份恢复。配置和备份都不提交项目仓库。
