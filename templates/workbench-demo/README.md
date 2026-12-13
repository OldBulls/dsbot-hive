# 通用协作工作台 · 静态演示版（workbench-demo）

这是**同一套新 UI 源码**产出的静态演示：双击 `index.html` 就能看，不需要 Node、不需要起服务、不连任何接口。

## 两档怎么选

| 你的目的 | 用哪个 | 怎么跑 |
|---|---|---|
| **只想看效果** | `templates/workbench-demo/`（本目录） | 双击 `index.html`，或把它拖进浏览器 |
| **要真用** | `templates/workbench-shell/` | 装 Node ≥ 22.19，`cd templates/workbench-shell && npm start` |

演示版里的数字、标题、线索全是示例数据，不涉及任何真实运营信息；真实数据只存在于你自己装好的 shell 里。

## 能点什么

- **六个入口**：今日作战台 / 内容与把关 / 发稿排期 / 选题弹药库 / 知乎与线索 / 通道与运维，随时切换，选中项是深色胶囊；
- **分页**：今日任务 12 条切 3 页、选题 18 条切 4 页，翻页自动回列表顶部，1 页时组件整体消失；
- **说明气泡**：标题后面的「?」点开就是说明弹层，问号紧跟标题文字，长标题时锚在标题块右上角；
- **浮层**：Toast、对话框、底部抽屉都能点开；
- **响应式**：390px 手机端切到可横滑胶囊条，1440 桌面端一行铺开。

## 为什么是 `app.js` 一个大文件

双击打开走的是 `file://`，浏览器按 CORS 规则会拒绝加载 `<script type="module">` 的模块导入。
所以本目录的 `app.js` 是**构建产物**：把 `../workbench-shell/public/components/*.js` 与 `src/demo-main.js` 合成一个经典脚本。

**不要手改 `app.js` / `app.css` / `tokens.css`**，它们都是复制/打包结果。改完母版后重新生成：

```bash
node templates/workbench-demo/build.mjs
```

| 文件 | 来源 |
|---|---|
| `app.js` | `../workbench-shell/public/components/{dom,chip,toast,dialog,help,states,pager,cover,poster,tabbar}.js` + `src/demo-main.js` |
| `tokens.css` / `app.css` | 直接复制 `../workbench-shell/public/` |
| `index.html` | `build.mjs` 内模板（保证 file:// 下无 manifest/无 service worker 依赖） |
| `src/demo-main.js` | 演示页面与示例数据（唯一需要手写的部分） |

## 换成你自己的数据

改 `src/demo-main.js` 顶部的 `DEMO` 对象即可：`today.kpis` / `today.tasks` / `works` / `calendar` / `ideas` / `zhihu` / `ops`。
改完跑一次 `node build.mjs`。
