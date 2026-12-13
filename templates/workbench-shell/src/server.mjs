/**
 * 通用协作工作台 · 服务入口
 *
 * 组装顺序：配置 → 数据库与迁移 → 审计 / 鉴权 / 动作追踪 / 数据版本 → 模块注册表 → 路由 → HTTP 服务。
 * 业务页面与接口不在本文件：业务接口写在 src/routes/*.mjs，业务模块写在 .workbench/modules/*.json。
 */
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadConfig, withBoundPort } from './config.mjs';
import { openDb } from './db.mjs';
import { RotatingLogger, nullLogger } from './lib/log.mjs';
import { AuditLogger } from './lib/audit.mjs';
import { AuthManager } from './http/auth.mjs';
import { ActionTracker } from './lib/actions.mjs';
import { DataVersionTracker } from './lib/data-version.mjs';
import { AutoSyncWorker } from './lib/auto-sync.mjs';
import { ModuleRegistry } from './lib/module-registry.mjs';
import { compileRoutes, createAuthRoutes, handleRequest } from './http/router.mjs';
import { exampleRoutes } from './routes/example.mjs';

const __filename = fileURLToPath(import.meta.url);
const ROOT_DIR = path.resolve(path.dirname(__filename), '..');
const PUBLIC_DIR = path.join(ROOT_DIR, 'public');
const DEFAULT_MODULES_DIR = path.join(ROOT_DIR, '.workbench', 'modules');

function listAssetFiles(publicDir) {
  const files = ['index.html', 'tokens.css', 'app.css', 'shell.js'];
  const compDir = path.join(publicDir, 'components');
  try {
    for (const name of fs.readdirSync(compDir)) {
      if (name.endsWith('.js')) files.push(`components/${name}`);
    }
  } catch {
    // 没有组件目录也不影响启动
  }
  return files;
}

export function createWorkbenchServer({
  port = Number(process.env.PORT ?? 8788),
  host = '127.0.0.1',
  dbPath = null,
  publicDir = PUBLIC_DIR,
  modulesDir = null,
  startTimers = true,
} = {}) {
  const cfg = loadConfig({ port });
  const modulesPath = path.resolve(modulesDir || process.env.WORKBENCH_MODULES_DIR || DEFAULT_MODULES_DIR);
  const db =
    dbPath === ':memory:'
      ? openDb(':memory:')
      : openDb(dbPath || cfg.db_path);
  const inMemory = dbPath === ':memory:';
  const logger = inMemory ? nullLogger : new RotatingLogger(path.join(cfg.logs_dir, 'app.log'));
  const audit = new AuditLogger(db, inMemory ? null : logger);
  const auth = new AuthManager(db, cfg, audit);
  const actions = new ActionTracker(db);
  const registry = new ModuleRegistry(modulesPath);
  const dataVersion = new DataVersionTracker({
    domains: ['overview', 'ops'],
    publicDir,
    assetFiles: listAssetFiles(publicDir),
  });

  const syncWorker = new AutoSyncWorker({
    watchDirs: [{ dir: modulesPath, ext: '.json' }],
    intervalMs: cfg.sync_interval_ms,
    onChange: () => {
      const snap = registry.load();
      dataVersion.bump(['overview']);
      return { summaryZh: `已加载 ${snap.modules.length} 个活跃业务模块` };
    },
  });

  const ctx = {
    cfg,
    db,
    logger,
    audit,
    auth,
    actions,
    dataVersion,
    modules: registry,
    sync: syncWorker,
    publicDir,
    startedAt: Date.now(),
    routes: compileRoutes([...createAuthRoutes(), ...exampleRoutes]),
  };

  const server = http.createServer((req, res) => {
    handleRequest(ctx, req, res);
  });

  let cleanupTimer = null;
  if (startTimers) {
    cleanupTimer = setInterval(() => {
      try {
        auth.cleanupExpired();
      } catch (err) {
        logger.warn('清理过期会话失败', { err: String(err?.message || err) });
      }
    }, 60 * 60 * 1000);
    cleanupTimer.unref?.();
  }

  const start = () =>
    new Promise((resolve, reject) => {
      server.once('error', reject);
      server.listen(port, host, () => {
        server.removeListener('error', reject);
        const addr = server.address();
        const boundPort = typeof addr === 'object' && addr ? addr.port : port;
        ctx.cfg = withBoundPort(cfg, boundPort);
        ctx.auth.cfg = ctx.cfg;
        syncWorker.start();
        logger.info('服务已启动', { host, port: boundPort });
        resolve({ host, port: boundPort, url: `http://${host}:${boundPort}` });
      });
    });

  const stop = () =>
    new Promise((resolve) => {
      syncWorker.stop();
      if (cleanupTimer) {
        clearInterval(cleanupTimer);
        cleanupTimer = null;
      }
      server.closeAllConnections?.();
      server.close(() => {
        try {
          db.close();
        } catch {
          // 已关闭则忽略
        }
        resolve();
      });
    });

  return { server, ctx, start, stop, syncWorker };
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === __filename;
if (isMain) {
  const port = Number(process.env.PORT ?? 8788);
  const host = process.env.HOST || '127.0.0.1';
  if (host !== '127.0.0.1' && host !== 'localhost') {
    console.error('安全红线：默认仅允许监听回环地址 127.0.0.1 / localhost；远程访问请通过 Tailscale Serve 之类的私有代理。');
    process.exit(1);
  }
  let app;
  try {
    app = createWorkbenchServer({ port, host });
  } catch (err) {
    console.error('工作台启动失败：', err?.message || err);
    process.exit(1);
  }
  app
    .start()
    .then((info) => {
      console.log(`WORKBENCH_READY ${info.url}`);
    })
    .catch((err) => {
      console.error('工作台启动失败：', err?.message || err);
      process.exit(1);
    });

  const shutdown = () => {
    app.stop().then(() => process.exit(0));
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}
