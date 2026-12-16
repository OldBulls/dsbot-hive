# 来源与合规归档记录（`vendor/muzhi-semantic-actions`）

- **上游仓库**：`https://github.com/JasperMZ-Zcy/muzhi-video-studio.git`
- **导入提交（Commit）**：`03d0800`（完整哈希：`03d0800513237f4a5ca40302ca5cb1218adf4024`）
- **导入日期**：`2026-12-16`
- **许可证**：`MIT`（原样保留上游根目录 `LICENSE`，不作重许可）
- **版权署名**：`Copyright (c) 2026 牧之远见（JasperMZ-Zcy）`

## 1. 本次导入清单（原样未修改源码）

- `LICENSE`（上游 MIT 许可证原文）
- `asset-record.json` 与 `PUBLIC-REUSE-RECORD.json`（上游公开通用源码确权与输入契约记录）
- `src/` 下共 7 个参数化关系与几何原语源码文件：
  1. `src/RowCanvasTransfer.tsx` — 列表行到画布空槽的同对象连续空间迁移（需 React 运行时）
  2. `src/FocusHandoff.tsx` — 相邻视觉层旧焦点退场与新焦点停读的有序交棒（需 React 运行时）
  3. `src/PolarContourMorph.tsx` — 单一星形闭合极坐标轮廓平滑形变（需 React 运行时）
  4. `src/CountParticleFill.tsx` — 有明确分母与单位的离散颗粒落体筑柱（需 React 运行时）
  5. `src/SceneCoordinate.ts` — 同世界坐标系相机推近、光标逆缩放与滚动制动纯函数（零运行时依赖）
  6. `src/ChartGeometry.ts` — 堆叠分母守恒与单调折线路径/端点同步纯函数（零运行时依赖）
  7. `src/PathArc.ts` — 三次贝塞尔曲线时间进度与弧长近似映射纯函数（零运行时依赖）

## 2. 排除范围与工程适配边界

- **未导入项**：未导入上游插件的工作流大脚本、`vendor/` 历史兼容包、任何垂类业务文案模板或展示样图。
- **使用边界**：这 7 个文件是**纯几何与状态机制原语，并非带现成视觉皮肤的成品镜头**。4 个 `.tsx` 组件需要宿主视频工程提供 React/Remotion 运行时与自有视觉节点，3 个 `.ts` 模块为无外部依赖的纯计算辅助函数；接入具体成片前需配合 `director-cut-studio` 的皮肤 Tokens 与当期核实过的数据源进行封装适配。
