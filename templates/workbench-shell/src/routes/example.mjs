/**
 * 示例路由（业务路由注册表的最小样板）
 *
 * 新增业务时照这个文件写：导出 `XxxRoutes` 数组，然后在 server.mjs 里
 * `compileRoutes([...exampleRoutes, ...yourRoutes])` 注册即可。
 *
 * 这里的 4 个接口都是只读或纯本地动作，在「单回环监听 + Host 白名单」边界内开放；
 * 一旦部署到公网或团队网段，务必在 handler 里加 `ctx.auth.requireBrowserAuth(req)`。
 */
import { sendJson } from '../http/errors.mjs';
import { readJsonBody } from '../http/guard.mjs';

function handleHealth(ctx, req, res) {
  sendJson(res, 200, {
    ok: true,
    status: '正常',
    uptimeSec: Math.floor((Date.now() - ctx.startedAt) / 1000),
    sync: ctx.sync?.getStatus() || null,
  });
}

function handleModules(ctx, req, res) {
  const snap = ctx.modules.snapshot();
  sendJson(res, 200, {
    ok: true,
    baseTabs: snap.baseTabs,
    collapseThreshold: snap.collapseThreshold,
    modules: snap.modules,
    invalidCount: snap.invalidCount,
    sync: ctx.sync?.getStatus() || null,
  });
}

function handleSyncStatus(ctx, req, res) {
  sendJson(res, 200, { ok: true, sync: ctx.sync?.getStatus() || null });
}

async function handleSyncTrigger(ctx, req, res) {
  await readJsonBody(req); // 有 body 也读掉，避免连接挂住；无 body 返回空对象
  const outcome = await ctx.sync.syncIfChanged({ force: true });
  sendJson(res, 200, { ok: true, outcome, sync: ctx.sync.getStatus() });
}

export const exampleRoutes = [
  { method: 'GET', pattern: '/api/health', handler: handleHealth },
  { method: 'GET', pattern: '/api/modules', handler: handleModules },
  { method: 'GET', pattern: '/api/sync/status', handler: handleSyncStatus },
  { method: 'POST', pattern: '/api/sync/trigger', handler: handleSyncTrigger },
];
