/**
 * 配置加载（通用层）
 *
 * 两种来源，优先级：环境变量 > WORKBENCH_HOME/config.json > 内置默认值。
 * 没有任何配置文件也能起来（只读浏览 + 组件示例），需要登录/写操作时再补密钥，
 * 不会因为缺配置就崩溃，也不会静默降级成无鉴权可写。
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { WbError } from './http/errors.mjs';
import { randomToken, sha256Hex } from './lib/hash.mjs';
import { normalizeAutomationConfig, DEFAULTS as AUTOMATION_DEFAULTS } from './lib/automation.mjs';

const PROJECT_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

export function resolveHomeDir() {
  return path.resolve(process.env.WORKBENCH_HOME || path.join(os.homedir(), '.local', 'share', 'workbench-shell'));
}

/** 生成一对「明文密钥 + sha256」，明文只打印一次，落盘的只有 sha256。 */
export function createKeyMaterial(bytes = 24) {
  const key = `wb_${randomToken(bytes)}`;
  return { key, sha256: sha256Hex(key) };
}

function readConfigFile(homeDir) {
  const cfgPath = path.join(homeDir, 'config.json');
  if (!fs.existsSync(cfgPath)) return null;
  const st = fs.statSync(cfgPath);
  const mode = st.mode & 0o777;
  if (mode !== 0o600) {
    throw new WbError('CONFIG_PERMS_INVALID', 500, `配置文件权限必须是 0600（当前 0${mode.toString(8)}）：${cfgPath}`);
  }
  const raw = JSON.parse(fs.readFileSync(cfgPath, 'utf8'));
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new WbError('CONFIG_INVALID', 500, 'config.json 必须是 JSON 对象');
  }
  return raw;
}

function splitList(value) {
  return String(value || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}

export function loadConfig({ homeDir = resolveHomeDir(), port = null } = {}) {
  const fileCfg = readConfigFile(homeDir) || {};
  const envPort = Number(process.env.PORT ?? fileCfg.port ?? 8788);
  const listenPort = Number.isInteger(port) && port >= 0 ? port : envPort;
  const host = String(process.env.HOST || fileCfg.host || '127.0.0.1');

  const envHosts = splitList(process.env.WORKBENCH_ALLOWED_HOSTS);
  const fileHosts = Array.isArray(fileCfg.allowed_hosts) ? fileCfg.allowed_hosts.map(String) : [];
  const baseHosts = envHosts.length > 0 ? envHosts : fileHosts;

  const keys = {
    admin_sha256: process.env.WORKBENCH_ADMIN_SHA256 || fileCfg?.keys?.admin_sha256 || null,
    readonly_sha256: process.env.WORKBENCH_READONLY_SHA256 || fileCfg?.keys?.readonly_sha256 || null,
    bot_sha256: process.env.WORKBENCH_BOT_SHA256 || fileCfg?.keys?.bot_sha256 || null,
  };

  const automationRaw = { ...(fileCfg.automation || {}) };
  if (process.env.WORKBENCH_AUTOMATION === '0') automationRaw.enabled = false;

  return {
    version: 1,
    root_dir: PROJECT_ROOT,
    home_dir: homeDir,
    rules_dir: path.join(PROJECT_ROOT, 'rules'),
    user_dir: path.join(PROJECT_ROOT, 'user'),
    automation: { ...AUTOMATION_DEFAULTS, ...normalizeAutomationConfig(automationRaw) },
    db_path: process.env.WORKBENCH_DB_PATH || fileCfg.db_path || path.join(homeDir, 'workbench.sqlite'),
    logs_dir: process.env.WORKBENCH_LOG_DIR || fileCfg.logs_dir || path.join(homeDir, 'logs'),
    listen: { host, port: listenPort },
    allowed_hosts: baseHosts.length > 0 ? baseHosts : ['127.0.0.1', 'localhost'],
    session_ttl_sec: Number(process.env.WORKBENCH_SESSION_TTL || fileCfg.session_ttl_sec || 604800),
    keys,
    bot_names: Array.isArray(fileCfg.bot_names) ? fileCfg.bot_names.map(String) : [],
    modules_dir: process.env.WORKBENCH_MODULES_DIR || fileCfg.modules_dir || path.join(homeDir, 'modules'),
    sync_interval_ms: Number(process.env.WORKBENCH_SYNC_INTERVAL_MS || fileCfg.sync_interval_ms || 5 * 60 * 1000),
  };
}

/** 服务真正监听后，把实际端口补进 Host 白名单（随机端口启动也能用）。 */
export function withBoundPort(cfg, port) {
  const hosts = new Set((cfg.allowed_hosts || []).map((h) => String(h).toLowerCase()));
  hosts.add(`127.0.0.1:${port}`);
  hosts.add(`localhost:${port}`);
  if (!hosts.has('127.0.0.1')) hosts.add('127.0.0.1');
  if (!hosts.has('localhost')) hosts.add('localhost');
  return { ...cfg, allowed_hosts: [...hosts] };
}
