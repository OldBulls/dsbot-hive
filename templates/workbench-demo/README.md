# 通用协作工作台 2.0 · 静态演示版（workbench-demo）

这是**同一套 2.0 工作台母版源码**产出的离线静态演示：直接双击 `index.html` 就能看，不需要 Node、不需要起服务、不连任何真实接口。

## 两档怎么选

| 你的目的 | 用哪个 | 怎么跑 |
|---|---|---|
| **只想看效果** | `templates/workbench-demo/`（本目录） | 双击 `index.html`，或把它拖进浏览器 |
| **要真用** | `templates/workbench-shell/`（2.0.0） | 装 Node ≥ 22.19，按 `references/18-install-v2-stages.md` 安装启动 |

演示版里的数字、标题、线索全是示例数据，不涉及任何真实运营信息；真实数据只存在于你自己装好的工作台目录里。

## 能点什么

- **六个入口**：今日作战台 / 内容与把关 / 发稿排期 / 选题弹药库 / 问答与线索 / 通道与运维，随时切换，选中项是深色胶囊（注：公开模板与静态演示采用通用名「问答与线索」；主 README 演示 GIF 录自作者私有实例，对应入口显示为「知乎与线索」，两者按各自语境命名）；
- **深浅色切换**：右上角按钮一键体验 2.0 令牌层的浅色 / 深色配色；
- **分页**：今日任务 12 条、选题 18 条、问题池 9 条自动分页，翻页自动回列表顶部，只有 1 页时组件自动隐藏；
- **说明气泡**：标题后面的「?」点开就是原生说明弹层，问号紧跟标题文字；
- **浮层**：Toast、原生对话框、底部抽屉与空态组件都能交互；
- **响应式**：390px 手机端切到可横滑胶囊条，1440px 桌面端一行铺开。

## 为什么是 `app.js` 一个经典脚本

双击打开走的是 `file://`，浏览器按 CORS 规则会拒绝加载 `<script type="module">` 的模块导入。
所以本目录的 `app.js` 是构建产物：把 2.0 `../workbench-shell/public/components/*.js`（11 个通用组件）与 `src/demo-main.js` 合成一个经典脚本。

**不要手改 `app.js` / `tokens.css` / `app.css` / `mobile.css` / `demo.css`**，它们都是复制或构建产物。改完源码后重新生成：

```bash
node templates/workbench-demo/build.mjs
```

| 文件 | 来源 |
|---|---|
| `app.js` | `../workbench-shell/public/components/{i18n,dom,toast,dialog,help,states,chip,pager,cover,poster,tabbar}.js` + `src/demo-main.js` |
| `tokens.css` / `app.css` / `mobile.css` | 直接复制自 `../workbench-shell/public/`（2.0 母版样式，图标路径自动转为相对路径以兼容 `file://`） |
| `icons/chevron-down.svg` | 复制自 `../workbench-shell/public/icons/`（供 `file://` 下本地下拉图标使用） |
| `demo.css` | 离线演示外壳布局与原生弹层样式（100% 复用 `tokens.css` 变量，零裸色值） |
| `index.html` | `build.mjs` 内模板（经典 `<script src="./app.js" defer>`，无 `type="module"`、无外链） |
| `src/demo-main.js` | 演示页面与示例数据（唯一需要手写的部分） |

## 换成你自己的示例数据

改 `src/demo-main.js` 顶部的 `DEMO_DATA` 对象即可：`overview` / `works` / `calendar` / `inspirations` / `qa` / `ops`。
改完跑一次 `node templates/workbench-demo/build.mjs`。
