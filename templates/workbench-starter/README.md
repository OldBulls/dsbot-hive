# 通用工作台骨架（纯 HTML / CSS / JS）

一份**单文件响应式**骨架，电脑端与手机端共用同一套 HTML / CSS / JS，不需要构建、不引第三方库、不写内联 `style`。复制整个目录即可当起点。

## 文件

| 文件 | 作用 |
|---|---|
| `index.html` | 结构：顶栏横滑标签 + 4 个固定底座面板 + 业务模块网格 |
| `app.css` | 全部样式（含窄屏适配与「减少动态效果」尊重） |
| `app.js` | 标签切换、状态中文映射、模块清单读取、后台静默同步 |

## 4 个固定通用底座

`总览` / `知识库` / `团队与定时` / `运维` —— 这四个**永远保留**，不随业务增删。

## 业务模块热插拔

- 约定路径：`.workbench/modules/<模块 id>.json`，清单文件 `.workbench/modules/index.json`。
- 清单格式：`[{ "id": "x", "name": "显示名", "summary": "一句话说明" }]`（或 `{ "modules": [...] }`）。
- 群建了 → 加一个 json；群删了 → 移走 json 并归档，**页面自动少一张卡，不报错、不白屏**。
- 后台静默同步：页面可见时每 30 秒重读清单，不需要用户手动刷新。

## 硬规范（照做，别自己发明）

1. **表单输入框字号 ≥ 16px**：否则 iOS 聚焦时会整页放大，体验直接崩。
2. **可点区域 ≥ 44×44px**：手指点得中。
3. **状态标签一律中文**：后端返回 `ok / pending / fail` 这类英文枚举，必须在 JS 里映射成「正常 / 待处理 / 失败」，**不许直接贴到页面上**。
4. **零内联 `style`**：所有样式进 `app.css`，方便统一改主题。
5. **圆角缩放不变尖**：`transform-origin: center` + 统一 `border-radius` 变量。
6. **尊重系统设置**：`prefers-reduced-motion` 时关掉动画。
7. **移动端顶栏横滑**：`overflow-x:auto` + `scroll-snap-type` + 隐藏滚动条，标签不换行不挤压。

## 做布局与动画前，先查官方文档（硬铁律）

新手和 AI 最容易在这里盲试返工。**动手写之前先查一次文档**，比反复改 CSS 快得多：

| 要做什么 | 先查这里 |
|---|---|
| 滚动联动动画、进度随滚动变化 | MDN `ScrollTimeline` / `ViewTimeline`；Chrome 官方 Web 文档的 scroll-driven animations 章节 |
| 横滑卡片停在对齐位置、监听停靠事件 | MDN `scroll-snap-type`、`scroll-snap-align`、`scrollsnapchange` 事件 |
| 圆角在缩放/描边时变尖、边缘发虚 | MDN `transform-origin`、`border-radius`、`will-change` |
| 移动端键盘弹起顶飞布局 | MDN `viewport`、`env(safe-area-inset-*)`、`interactive-widget` |
| 触摸手势、滑动阻尼 | MDN Pointer Events、`touch-action`、`overscroll-behavior` |
| 无障碍与键盘操作 | MDN ARIA `role="tab"` / `aria-selected`、焦点管理 |

> 一句话：**先查官方文档确认 API 存在与兼容性，再写代码；不要凭记忆猜属性名。**

## 本地预览

```bash
# 任选其一，直接开本地静态服务（不要用 file:// 测 fetch）
python3 -m http.server 8080
# 然后浏览器打开 http://127.0.0.1:8080
```

## 接入真实数据

1. 把 `paintCounts({...})` 换成你的统计接口返回。
2. 把 `loadModules()` 的 `fetch` 地址换成你的模块清单接口。
3. 搜索表单的 `submit` 里换成真实检索请求。

骨架本身**不含任何业务数据、密钥或私有域名**，可安全分发给学员。
