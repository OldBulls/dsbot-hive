import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { readFrontendFile } from './helpers/frontend-sources.mjs';
const OPS_JS = readFrontendFile('views/ops/index.js');
const PAGER_JS = readFrontendFile('components/route-pager.js');
const SHELL_JS = readFrontendFile('shell.js');

test('W156 运维页并发竞态修复：renderOps 过期渲染零副作用，监听与状态收口到 commit() 闭包且仅校验通过后执行', () => {
  const opsStart = OPS_JS.indexOf('async function renderOps(');
  assert.ok(opsStart > 0, '应能定位 renderOps 函数体');
  const opsBody = OPS_JS.slice(opsStart);

  // 1. renderOps 必须接受 isStale 回调，并在 await Promise.allSettled 后立即短路退出
  assert.match(
    opsBody,
    /async function renderOps\(root,\s*anchor,\s*\{\s*isStale\s*=\s*\(\)\s*=>\s*false\s*\}\s*=\s*\{\}\)/
  );
  const settledIdx = opsBody.indexOf('await Promise.allSettled([');
  const todoStart = opsBody.indexOf('const buildTodoNodes = () =>');
  const segStart = opsBody.indexOf('// 分段控件（待办 / 采集 / 引擎）');
  const commitIdx = opsBody.indexOf('return () => {');
  assert.ok(settledIdx > 0 && todoStart > settledIdx && segStart > todoStart && commitIdx > segStart);

  // 非惰性执行的前置代码（不含 buildTodoNodes/buildGatherNodes/buildEngineNodes 里的点击回调定义）
  const eagerPreCommit = opsBody.slice(0, todoStart) + '\n' + opsBody.slice(segStart, commitIdx);
  const postSettledBeforeBuild = opsBody.slice(settledIdx, todoStart);
  const commitBody = opsBody.slice(commitIdx);

  assert.match(postSettledBeforeBuild, /if\s*\(isStale\(\)\)\s*return\s+null;/, 'Promise.allSettled 后必须第一时间校验 isStale()');

  // 2. commit() 之前严禁出现任何全局监听/状态/轮询副作用
  assert.equal(eagerPreCommit.includes('stopOpsSegListeners()'), false, 'renderOps 主体不得直接调用 stopOpsSegListeners()');
  assert.equal(/\bopsSegBinding\s*=/.test(eagerPreCommit), false, 'renderOps 主体不得直接覆写全局 opsSegBinding');
  assert.equal(/opsSegBinding\.attach\(\)/.test(eagerPreCommit), false, 'renderOps 主体不得直接 attach 全局监听');
  assert.equal(eagerPreCommit.includes('startAutoWatch()'), false, 'renderOps 主体不得直接启动 startAutoWatch()');
  assert.equal(/state\.attention\s*=/.test(eagerPreCommit), false, 'renderOps 主体不得提前写 state.attention');
  assert.equal(/state\.egoLite\s*=/.test(eagerPreCommit), false, 'renderOps 主体不得提前写 state.egoLite');
  assert.equal(/state\.opsAutomation\s*=/.test(eagerPreCommit), false, 'renderOps 主体不得提前写 state.opsAutomation');
  assert.equal(/state\.redSchedDraft\s*=/.test(eagerPreCommit), false, 'renderOps 主体不得提前写 state.redSchedDraft');
  assert.equal(/state\.gatherFolds\.\w+\s*=/.test(eagerPreCommit), false, 'renderOps 主体不得提前写 state.gatherFolds');
  assert.equal(/clearTimeout\(state\.(?:videoPollTimer|mediaPollTimer)\)/.test(eagerPreCommit), false, 'renderOps 主体不得提前清轮询定时器');

  // 3. commit() 闭包内部必须二次校验 isStale()，并按「先 detach 旧 → 替换引用 → attach 新」顺序执行
  assert.match(commitBody, /if\s*\(isStale\(\)\)\s*return\s+false;/, 'commit() 入口须再次校验 isStale()');
  const detachPos = commitBody.indexOf('stopOpsSegListeners()');
  const assignPos = commitBody.indexOf('opsSegBinding = nextSegBinding');
  const attachPos = commitBody.indexOf('opsSegBinding.attach()');
  assert.ok(detachPos > 0 && assignPos > detachPos && attachPos > assignPos, '必须严格满足 stopOpsSegListeners → 赋值 → attach 顺序');

  // 4. renderPane（移动端）与 renderActiveRoute（桌面端）均须传 isStale 且仅在校验通过后执行 commitHook() 与 replaceChildren(frag)
  const paneStart = PAGER_JS.indexOf('async function renderPane(');
  const paneEnd = PAGER_JS.indexOf('export function attachPullToRefresh(', paneStart);
  assert.ok(paneStart > 0 && paneEnd > paneStart);
  const paneBody = PAGER_JS.slice(paneStart, paneEnd);
  assert.match(paneBody, /const isStale = \(\) => mySeq !== entry\.seq \|\| !pagerState\.active;/);
  assert.match(paneBody, /commitHook = await pagerHooks\.renderViewIntoFragment\(/);
  const paneStalePos = paneBody.indexOf('if (isStale()) return;');
  const paneCommitPos = paneBody.indexOf("if (typeof commitHook === 'function') commitHook();");
  const paneMountPos = paneBody.indexOf('entry.inner.replaceChildren(frag);');
  assert.ok(paneStalePos > 0 && paneCommitPos > paneStalePos && paneMountPos > paneCommitPos, 'renderPane 须先校验 isStale 再原子执行 commitHook 与挂载 DOM');

  const routeStart = SHELL_JS.indexOf('async function renderActiveRoute(');
  const routeEnd = SHELL_JS.indexOf('function isUserActivelyEditing(', routeStart);
  assert.ok(routeStart > 0 && routeEnd > routeStart);
  const routeBody = SHELL_JS.slice(routeStart, routeEnd);
  assert.match(routeBody, /const isStale = \(\) => seq !== shellRenderSeq;/);
  assert.match(routeBody, /commitHook = await renderViewIntoFragment\(/);
  const routeStalePos = routeBody.indexOf('if (isStale()) return;');
  const routeCommitPos = routeBody.indexOf("if (typeof commitHook === 'function') commitHook();");
  const routeMountPos = routeBody.indexOf('root.replaceChildren(frag);');
  assert.ok(routeStalePos > 0 && routeCommitPos > routeStalePos && routeMountPos > routeCommitPos, '桌面端 renderActiveRoute 须先校验 isStale 再原子执行 commitHook 与挂载 DOM');

  // 5. commitPagerSettle 补传当前路由的 anchor 与 query，防止手机端冷刷新丢锚点
  const settleStart = PAGER_JS.indexOf('function commitPagerSettle()');
  const settleEnd = PAGER_JS.indexOf('export function schedulePagerSettle()', settleStart);
  assert.ok(settleStart > 0 && settleEnd > settleStart);
  const settleBody = PAGER_JS.slice(settleStart, settleEnd);
  assert.match(settleBody, /anchor:\s*curRoute === targetRoute \? cur\.anchor : ''/, 'commitPagerSettle 须透传当前路由 anchor');
});
