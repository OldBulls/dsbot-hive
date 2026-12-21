import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadConfig } from './config.mjs';
import { openDb } from './db.mjs';
import { createLogger, registerRedactRules } from './lib/log.mjs';
import { AuditLogger } from './lib/audit.mjs';
import { AuthManager } from './http/auth.mjs';
import { createAdapters } from './adapters/index.mjs';
import { OutboxWorker } from './lib/outbox.mjs';
import { ActionTracker } from './lib/actions.mjs';
import { ACTION_LABELS, registerDynamicLabels } from './lib/zh-codes.mjs';
import { loadLabels } from './lib/rules-loader.mjs';
import { RedCheckScheduler } from './lib/red-check-scheduler.mjs';
import { AutoSyncWorker } from './lib/auto-sync.mjs';
import { PublishedAutomationWorker } from './lib/published-automation.mjs';
import { PublishDetectScheduler } from './lib/publish-detect.mjs';
import { KbRecovery } from './lib/kb-recovery.mjs';
import { DataVersionTracker, scanAssetFiles } from './lib/data-version.mjs';
import { handleRequest } from './http/router.mjs';

export const INSTANCE_REDACT_RULES = [[/ckb_[A-Za-z0-9_-]{8,}/g, 'ckb_***']];
export const INSTANCE_MUTEX_ACTIONS = ['import', 'outbox_retry_all', 'check_all', 'jobs_replay_all', 'publish_detect_manual', 'video_repair'];
export const INSTANCE_DOMAINS = ['overview', 'works', 'calendar', 'inspirations', 'zhihu', 'qa', 'ops'];
export const INSTANCE_ASSET_FILES = scanAssetFiles();

registerRedactRules(INSTANCE_REDACT_RULES);

let privateInitFn = null;
const PRIVATE_OPS_FILE = fileURLToPath(new URL('./private/ops-private.mjs', import.meta.url));
if (fs.existsSync(PRIVATE_OPS_FILE)) {
  const privMod = await import('./private/ops-private.mjs');
  if (typeof privMod.initPrivate === 'function') {
    privateInitFn = privMod.initPrivate;
  }
}

export function createApp(cfg, { startTimers = true } = {}) {
  registerDynamicLabels(loadLabels({ userDir: cfg?.user_dir ?? null }));

  const db = openDb(cfg.db_path);
  const logger = createLogger(path.join(cfg.logs_dir, 'app.log'), {
    redactRules: INSTANCE_REDACT_RULES,
  });
  const audit = new AuditLogger(db);
  const auth = new AuthManager(db, cfg, audit);

  const ctx = { cfg, db, logger, audit, auth, adapters: null, kb: null, outbox: null, actions: null, dataVersion: null };
  const adapters = createAdapters(cfg, logger, {}, () => ctx.kb);
  ctx.adapters = adapters;
  ctx.kb = adapters.kb;

  const outbox = new OutboxWorker(db, ctx.kb, audit, logger);
  const actions = new ActionTracker(db, {
    labels: ACTION_LABELS,
    mutexActions: INSTANCE_MUTEX_ACTIONS,
  });
  const dataVersion = new DataVersionTracker({
    domains: INSTANCE_DOMAINS,
  });

  ctx.outbox = outbox;
  ctx.actions = actions;
  ctx.dataVersion = dataVersion;

  const redCheckScheduler = new RedCheckScheduler(ctx);
  ctx.redCheckScheduler = redCheckScheduler;
  const autoSync = new AutoSyncWorker(ctx);
  const publishedAutomation = new PublishedAutomationWorker(ctx);
  ctx.publishedAutomation = publishedAutomation;
  const publishDetect = new PublishDetectScheduler(ctx);
  ctx.publishDetect = publishDetect;
  const kbRecovery = new KbRecovery(ctx);
  ctx.kbRecovery = kbRecovery;
  ctx.autoSync = autoSync;

  const privateHandle = privateInitFn ? privateInitFn(ctx, { startTimers }) : null;

  const server = http.createServer((req, res) => {
    handleRequest(ctx, req, res);
  });

  let cleanupTimer = null;
  if (startTimers) {
    outbox.start(60000);
    redCheckScheduler.start(30000);
    autoSync.start();
    publishedAutomation.start();
    publishDetect.start();
    kbRecovery.start();
    cleanupTimer = setInterval(() => {
      try {
        auth.cleanupExpired();
      } catch (err) {
        logger.warn('cleanupExpired failed', { err: String(err?.message || err) });
      }
    }, 60 * 60 * 1000);
    cleanupTimer.unref();
  }

  async function listen(port = cfg.listen.port) {
    return new Promise((resolve, reject) => {
      server.once('error', reject);
      server.listen(port, '127.0.0.1', () => {
        server.off('error', reject);
        const addr = server.address();
        const actualPort = typeof addr === 'object' && addr ? addr.port : port;
        if (!cfg.allowed_hosts.includes(`127.0.0.1:${actualPort}`)) {
          cfg.allowed_hosts.push(`127.0.0.1:${actualPort}`);
        }
        if (!cfg.allowed_hosts.includes(`localhost:${actualPort}`)) {
          cfg.allowed_hosts.push(`localhost:${actualPort}`);
        }
        logger.info('server listening', { host: '127.0.0.1', port: actualPort });
        resolve({ host: '127.0.0.1', port: actualPort });
      });
    });
  }

  async function close() {
    outbox.stop();
    redCheckScheduler.stop();
    privateHandle?.stop?.();
    autoSync.stop();
    publishedAutomation.stop();
    publishDetect.stop();
    kbRecovery.stop();
    if (cleanupTimer) {
      clearInterval(cleanupTimer);
      cleanupTimer = null;
    }
    server.closeAllConnections?.();
    await new Promise((resolve) => server.close(() => resolve()));
    db.close();
  }

  return { server, ctx, listen, close };
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const cfg = loadConfig(undefined, { allowMissingConfig: true });
  const app = createApp(cfg, { startTimers: true });
  app.listen(cfg.listen.port).catch((err) => {
    console.error('Failed to start workbench:', err?.message || err);
    process.exit(1);
  });

  const shutdown = async () => {
    await app.close();
    process.exit(0);
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}
