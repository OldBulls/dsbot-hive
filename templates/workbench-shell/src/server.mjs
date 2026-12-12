import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { applySecurityHeaders, checkRequestGuards, GuardError } from './http/guard.mjs';
import { serveStatic } from './http/static.mjs';
import { AutoSyncWorker } from './lib/auto-sync.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');
const PUBLIC_DIR = path.join(ROOT_DIR, 'public');
const MODULES_DIR = path.resolve(
  process.env.WORKBENCH_MODULES_DIR || path.join(ROOT_DIR, '.workbench', 'modules')
);

const BASE_TABS = [
  { id: 'overview', label: '总览', kind: 'base' },
  { id: 'kb', label: '知识库', kind: 'base' },
  { id: 'team', label: '团队与定时', kind: 'base' },
  { id: 'ops', label: '运维', kind: 'base' },
];

function loadModulesSnapshot() {
  if (!fs.existsSync(MODULES_DIR)) {
    return { modules: [], invalidFiles: [] };
  }
  const modules = [];
  const invalidFiles = [];
  const entries = fs.readdirSync(MODULES_DIR, { withFileTypes: true });
  for (const ent of entries) {
    if (!ent.isFile() || !ent.name.endsWith('.json') || ent.name.startsWith('.')) continue;
    const full = path.join(MODULES_DIR, ent.name);
    try {
      const raw = JSON.parse(fs.readFileSync(full, 'utf8'));
      if (!raw || typeof raw !== 'object' || !raw.id || !raw.name) {
        invalidFiles.push(ent.name);
        continue;
      }
      if (raw.status === 'archived') continue;
      modules.push({
        id: String(raw.id),
        name: String(raw.name),
        shortName: String(raw.shortName || raw.name).slice(0, 10),
        summary: String(raw.summary || ''),
        status: String(raw.status || 'active'),
        updatedAt: String(raw.updatedAt || ''),
        widgets: Array.isArray(raw.widgets) ? raw.widgets : [],
      });
    } catch {
      invalidFiles.push(ent.name);
    }
  }
  modules.sort((a, b) => a.id.localeCompare(b.id));
  return { modules, invalidFiles };
}

function sendJson(res, status, payload) {
  const body = Buffer.from(JSON.stringify(payload), 'utf8');
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': String(body.length),
  });
  res.end(body);
}

export function createWorkbenchServer({ port = Number(process.env.PORT ?? 8788), host = '127.0.0.1' } = {}) {
  const startedAt = Date.now();
  let cachedSnapshot = loadModulesSnapshot();

  const syncWorker = new AutoSyncWorker({
    watchDirs: [{ dir: MODULES_DIR, ext: '.json' }],
    intervalMs: Number(process.env.WORKBENCH_SYNC_INTERVAL_MS || 5 * 60 * 1000),
    onChange: () => {
      cachedSnapshot = loadModulesSnapshot();
      return { summaryZh: `已加载 ${cachedSnapshot.modules.length} 个活跃业务模块` };
    },
  });

  const extraHosts = String(process.env.WORKBENCH_ALLOWED_HOSTS || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

  const server = http.createServer(async (req, res) => {
    const traceId = crypto.randomBytes(6).toString('hex');
    const addr = server.address();
    const activePort = typeof addr === 'object' && addr ? addr.port : port;
    const allowedHosts = [
      `127.0.0.1:${activePort}`,
      `localhost:${activePort}`,
      '127.0.0.1',
      'localhost',
      ...extraHosts,
    ];

    const urlObj = new URL(req.url || '/', `http://127.0.0.1:${activePort}`);
    const pathname = urlObj.pathname;
    const isApi = pathname.startsWith('/api/');
    applySecurityHeaders(res, { isApi, traceId });

    try {
      checkRequestGuards(req, { allowedHosts });
    } catch (err) {
      if (err instanceof GuardError) {
        sendJson(res, err.status, { ok: false, code: err.code, message: err.message });
        return;
      }
      sendJson(res, 403, { ok: false, code: 'FORBIDDEN', message: '请求被安全策略拦截' });
      return;
    }

    const method = (req.method || 'GET').toUpperCase();

    if (pathname === '/api/health' && (method === 'GET' || method === 'HEAD')) {
      sendJson(res, 200, {
        ok: true,
        status: '正常',
        uptimeSec: Math.floor((Date.now() - startedAt) / 1000),
        sync: syncWorker.getStatus(),
      });
      return;
    }

    if (pathname === '/api/modules' && (method === 'GET' || method === 'HEAD')) {
      sendJson(res, 200, {
        ok: true,
        baseTabs: BASE_TABS,
        collapseThreshold: 3,
        modules: cachedSnapshot.modules,
        invalidCount: cachedSnapshot.invalidFiles.length,
        sync: syncWorker.getStatus(),
      });
      return;
    }

    if (pathname === '/api/sync/status' && (method === 'GET' || method === 'HEAD')) {
      sendJson(res, 200, { ok: true, sync: syncWorker.getStatus() });
      return;
    }

    if (pathname === '/api/sync/trigger' && method === 'POST') {
      const outcome = await syncWorker.syncIfChanged({ force: true });
      sendJson(res, 200, { ok: true, outcome, sync: syncWorker.getStatus() });
      return;
    }

    if (method === 'GET' || method === 'HEAD') {
      const served = serveStatic(req, res, pathname, PUBLIC_DIR);
      if (served) return;
    }

    sendJson(res, 404, { ok: false, code: 'NOT_FOUND', message: '未找到请求的资源' });
  });

  const stop = () =>
    new Promise((resolve) => {
      syncWorker.stop();
      server.close(() => resolve());
    });

  const start = () =>
    new Promise((resolve, reject) => {
      server.once('error', reject);
      server.listen(port, host, () => {
        server.removeListener('error', reject);
        syncWorker.start();
        const addr = server.address();
        const boundPort = typeof addr === 'object' && addr ? addr.port : port;
        resolve({ host, port: boundPort, url: `http://${host}:${boundPort}` });
      });
    });

  return { server, start, stop, syncWorker };
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === __filename;
if (isMain) {
  const port = Number(process.env.PORT ?? 8788);
  const host = process.env.HOST || '127.0.0.1';
  if (host !== '127.0.0.1' && host !== 'localhost') {
    console.error('安全红线：默认仅允许监听回环地址 127.0.0.1 / localhost，远程访问请通过 Tailscale Serve 代理。');
    process.exit(1);
  }
  const app = createWorkbenchServer({ port, host });
  app
    .start()
    .then((info) => {
      console.log(`WORKBENCH_READY ${info.url}`);
    })
    .catch((err) => {
      console.error('工作台启动失败：', err.message);
      process.exit(1);
    });

  const shutdown = () => {
    app.stop().then(() => process.exit(0));
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}
