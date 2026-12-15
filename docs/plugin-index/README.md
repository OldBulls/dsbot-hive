# dsbot-hive DeepSeek Harness 插件索引

本目录存放面向 **DeepSeek Harness（DSH ≥ 0.3.0-rc.2）** 的官方插件市场索引（format 1），通过 GitHub Pages（`main` 分支 `/docs`）直接对外提供静态访问。

## 索引源 URL

```text
https://oldbulls.github.io/dsbot-hive/plugin-index/index.json
```

## 学员如何使用

1. 打开 DeepSeek Harness → **插件** → **实验性插件** → 打开 **自定义插件索引** 开关。
2. 切换到 **发现** 标签页 → 点击 **添加索引源** → 粘贴上面的索引源 URL。
3. 在列表中找到 **dsbot-hive 个人 AI 团队底座**，点击 **安装**（确认框核对来源仓库与提交 SHA 后确认），装完**完全退出并重开 DeepSeek Harness** 生效。

> **重要提醒**：插件安装方式与手动复制到 `~/.agents/skills/dsbot-hive` **二选一即可**。若两处同时存在，DSH 的文件系统技能（`~/.agents/skills/`，优先级 `rank=500`）会覆盖插件内置技能（`rank=600`），升级插件后可能看不到新版；如改用插件方式，请先移走手动副本。

## 维护与重新生成

修改版本或发布新提交后，使用仓库脚本生成并校验索引（不手改 JSON，避免版本号或提交 SHA 漂移）：

```bash
node scripts/build-plugin-index.mjs --commit <40位公开仓提交SHA> --timestamp <Unix秒>
node scripts/build-plugin-index.mjs --check
```
