import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { WbError } from './http/errors.mjs';
import { loadWorkbenchConfig, REPO_ROOT } from './lib/rules-loader.mjs';

export const DEFAULT_BOT_NAMES = Object.freeze([
  'shiyi',
  'chief',
  'architect',
  'developer',
  'auditor',
  'social_ops',
  'qa_growth',
  'copywriter',
  'visual',
  'video',
  'growth',
  'kb_steward',
]);

const TOP_KEYS = new Set([
  'version',
  'schema',
  'home_dir',
  'user_dir',
  'db_path',
  'logs_dir',
  'modules_dir',
  'sync_interval_ms',
  'host',
  'port',
  'adminKeyHash',
  'readonlyKeyHash',
  'botKeyHash',
  'brand',
  'pages',
  'route_aliases',
  'platforms',
  'platforms_config',
  'listen',
  'allowed_hosts',
  'keys',
  'session_ttl_sec',
  'kb',
  'adapters',
  'asset_root',
  'asset_dirs',
  'sources',
  'importers',
  'ffprobe',
  'bot_names',
  'automation',
  'published_automation',
  'edit_window_days',
  'publish_detect',
  'publishDetect',
  'dispatch',
  'cover',
  'heartbeats',
  'reconcile',
  'project_scope',
  'retro_file_prefix',
]);

export const DEFAULT_EDIT_WINDOW_DAYS = 3;

export function readEditWindowDays(cfgOrDays) {
  if (typeof cfgOrDays === 'number' && Number.isFinite(cfgOrDays)) {
    return Math.min(30, Math.max(1, Math.trunc(cfgOrDays)));
  }
  const raw =
    cfgOrDays?.edit_window_days ??
    cfgOrDays?.publishDetect?.editWindowDays ??
    cfgOrDays?.publish_detect?.edit_window_days ??
    cfgOrDays?.publish_detect?.editWindowDays ??
    cfgOrDays?.automation?.editWindowDays;
  const n = Number(raw);
  if (Number.isFinite(n) && n >= 1) {
    return Math.min(30, Math.trunc(n));
  }
  return DEFAULT_EDIT_WINDOW_DAYS;
}

const HOST_LABEL_RE = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)*$/;
const PORT_RE = /^[1-9]\d{0,4}$/;
const IPV4_LIKE_RE = /^\d+(?:\.\d+)*$/;

export function validateAllowedHost(entry) {
  if (typeof entry !== 'string' || entry.length === 0) {
    throw new WbError('CONFIG_INVALID', 500, 'allowed_hosts entries must be non-empty strings');
  }
  if (entry !== entry.trim() || /\s/.test(entry)) {
    throw new WbError('CONFIG_INVALID', 500, `Invalid allowed_hosts entry (whitespace not allowed): ${entry}`);
  }
  if (
    entry.includes('*') ||
    entry.includes('://') ||
    entry.includes('/') ||
    entry.includes('?') ||
    entry.includes('#') ||
    entry.includes('@') ||
    entry.includes('\\')
  ) {
    throw new WbError(
      'CONFIG_INVALID',
      500,
      `Invalid allowed_hosts entry (exact hostname or host:port only): ${entry}`
    );
  }
  const parts = entry.split(':');
  if (parts.length > 2) {
    throw new WbError('CONFIG_INVALID', 500, `Invalid allowed_hosts entry: ${entry}`);
  }
  const hostPart = parts[0].toLowerCase();
  if (!hostPart || hostPart.length > 253 || !HOST_LABEL_RE.test(hostPart)) {
    throw new WbError('CONFIG_INVALID', 500, `Invalid hostname in allowed_hosts: ${entry}`);
  }
  if (IPV4_LIKE_RE.test(hostPart)) {
    const octets = hostPart.split('.');
    if (
      octets.length !== 4 ||
      octets.some((o) => Number(o) > 255 || (o.length > 1 && o.startsWith('0'))) ||
      hostPart === '0.0.0.0'
    ) {
      throw new WbError('CONFIG_INVALID', 500, `Invalid IPv4 host in allowed_hosts: ${entry}`);
    }
  }
  if (parts.length === 2) {
    const portStr = parts[1];
    if (!PORT_RE.test(portStr) || Number(portStr) > 65535) {
      throw new WbError('CONFIG_INVALID', 500, `Invalid port in allowed_hosts: ${entry}`);
    }
    return `${hostPart}:${portStr}`;
  }
  return hostPart;
}

export function resolveHomeDir({ userDir = null } = {}) {
  if (process.env.WB_HOME) return path.resolve(process.env.WB_HOME);
  if (process.env.WORKBENCH_HOME) return path.resolve(process.env.WORKBENCH_HOME);
  const wb = loadWorkbenchConfig({ userDir });
  if (wb.homeDir) return path.resolve(String(wb.homeDir));
  if (fs.existsSync(path.join(REPO_ROOT, 'config.json'))) return REPO_ROOT;
  return path.resolve(path.join(os.homedir(), '.local', 'share', 'ai-workbench'));
}

function normalizeReserveNightSlot(raw) {
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    return { count: Math.max(0, Math.trunc(raw)), hour: '22:00' };
  }
  if (raw && typeof raw === 'object') {
    const count = Number.isFinite(Number(raw.count)) ? Math.max(0, Math.trunc(Number(raw.count))) : 1;
    const hour = typeof raw.hour === 'string' && /^\d{2}:\d{2}$/.test(raw.hour.trim()) ? raw.hour.trim() : '22:00';
    return { count, hour };
  }
  return { count: 1, hour: '22:00' };
}

function mergePublishDetectConfig(wbDefault = {}, rawLegacy = {}, rawNext = {}) {
  const base = wbDefault && typeof wbDefault === 'object' ? wbDefault : {};
  const legacy = rawLegacy && typeof rawLegacy === 'object' ? rawLegacy : {};
  const next = rawNext && typeof rawNext === 'object' ? rawNext : {};

  const baseDeep = base.deep && typeof base.deep === 'object' ? base.deep : {};
  const nextDeep = next.deep && typeof next.deep === 'object' ? next.deep : {};
  const legacyDeep = legacy.deep && typeof legacy.deep === 'object' ? legacy.deep : {};

  const slots =
    Array.isArray(nextDeep.slots) && nextDeep.slots.length > 0
      ? nextDeep.slots
      : Array.isArray(legacyDeep.slots) && legacyDeep.slots.length > 0
        ? legacyDeep.slots
        : Array.isArray(legacy.deep_times) && legacy.deep_times.length > 0
          ? legacy.deep_times
          : Array.isArray(baseDeep.slots) && baseDeep.slots.length > 0
            ? baseDeep.slots
            : ['14:30', '18:30', '21:30', '23:40'];

  const lightSlots =
    Array.isArray(next.lightSlots) && next.lightSlots.length > 0
      ? next.lightSlots
      : Array.isArray(legacy.lightSlots) && legacy.lightSlots.length > 0
        ? legacy.lightSlots
        : Array.isArray(base.lightSlots) && base.lightSlots.length > 0
          ? base.lightSlots
          : [
              '12:00', '12:30', '13:00', '13:30', '14:00', '14:30',
              '15:00', '15:30', '16:00', '16:30', '17:00', '17:30',
              '18:00', '18:30', '19:00', '19:30', '20:00', '20:30',
              '21:00', '21:30', '22:00', '22:30', '23:00', '23:30',
              '23:45',
            ];

  const baseConn = base.connectors && typeof base.connectors === 'object' ? base.connectors : {};
  const legacyConn = legacy.connectors && typeof legacy.connectors === 'object' ? legacy.connectors : {};
  const nextConn = next.connectors && typeof next.connectors === 'object' ? next.connectors : {};
  const connectors = {};
  const connIds = new Set([...Object.keys(baseConn), ...Object.keys(legacyConn), ...Object.keys(nextConn)]);
  for (const id of connIds) {
    connectors[id] = {
      ...(baseConn[id] || {}),
      ...(legacyConn[id] || {}),
      ...(nextConn[id] || {}),
    };
  }

  const deepEnabled =
    nextDeep.enabled !== undefined
      ? Boolean(nextDeep.enabled)
      : legacyDeep.enabled !== undefined
        ? Boolean(legacyDeep.enabled)
        : Boolean(baseDeep.enabled);

  const egoBrowserBin = String(
    nextDeep.egoBrowserBin ?? legacyDeep.egoBrowserBin ?? legacy.ego_browser_bin ?? baseDeep.egoBrowserBin ?? ''
  ).trim();

  const maxDailyRuns = Number.isFinite(Number(nextDeep.maxDailyRuns ?? legacyDeep.maxDailyRuns ?? baseDeep.maxDailyRuns))
    ? Math.max(1, Math.min(20, Math.trunc(Number(nextDeep.maxDailyRuns ?? legacyDeep.maxDailyRuns ?? baseDeep.maxDailyRuns))))
    : 4;

  const reserveNightSlot = normalizeReserveNightSlot(
    nextDeep.reserveNightSlot ?? legacyDeep.reserveNightSlot ?? baseDeep.reserveNightSlot
  );

  const l4Fallback = Boolean(next.match?.l4Fallback ?? legacy.match?.l4Fallback ?? base.match?.l4Fallback ?? false);

  const editWindowDays = readEditWindowDays({
    edit_window_days: next.editWindowDays ?? legacy.edit_window_days ?? legacy.editWindowDays ?? base.editWindowDays,
  });

  const breakerHours = Number.isFinite(Number(next.breakerHours ?? legacy.breakerHours ?? base.breakerHours))
    ? Math.max(1, Math.min(168, Math.trunc(Number(next.breakerHours ?? legacy.breakerHours ?? base.breakerHours))))
    : 24;

  const settlementTime = String(
    next.settlementTime ?? legacy.settlement_time ?? legacy.settlementTime ?? base.settlementTime ?? '00:05'
  ).trim();

  const tickIntervalSec = Number.isFinite(Number(next.tickIntervalSec ?? base.tickIntervalSec))
    ? Math.max(5, Math.min(300, Math.trunc(Number(next.tickIntervalSec ?? base.tickIntervalSec))))
    : 30;

  const enabled = next.enabled !== undefined ? Boolean(next.enabled) : legacy.enabled !== undefined ? Boolean(legacy.enabled) : base.enabled !== false;

  return {
    enabled,
    tickIntervalSec,
    lightSlots: lightSlots.map((s) => String(s).trim()).filter(Boolean),
    deep: {
      enabled: deepEnabled,
      maxDailyRuns,
      reserveNightSlot,
      slots: slots.map((s) => String(s).trim()).filter(Boolean),
      egoBrowserBin,
    },
    match: {
      l4Fallback,
    },
    settlementTime,
    editWindowDays,
    breakerHours,
    connectors,
    // 透传任何旧键给各平台连接器自适配（本文件不硬编码任何平台字段名）
    legacyRaw: legacy,
  };
}

export function defaultConfig(keys = {}, { userDir = null } = {}) {
  const wb = loadWorkbenchConfig({ userDir });
  const listenHost = String(wb.listen?.host || '127.0.0.1');
  const listenPort = Number.isInteger(Number(wb.listen?.port)) && Number(wb.listen?.port) > 0 ? Number(wb.listen.port) : 8788;
  const kbAdapter = wb.adapters?.kb || {};
  const kbHttp = kbAdapter.http || {};
  const mediaAdapter = wb.adapters?.mediaProbe || {};
  const imp = wb.importers || {};

  return {
    version: 1,
    listen: { host: listenHost, port: listenPort },
    allowed_hosts: [`${listenHost}:${listenPort}`, `localhost:${listenPort}`],
    keys,
    session_ttl_sec: 604800,
    kb: {
      mode: String(kbAdapter.mode || 'obsidian-local'),
      vault_dir: String(kbAdapter.vaultDir || ''),
      base_url: String(kbHttp.baseUrl || ''),
      token_file: String(kbHttp.tokenFile || ''),
      timeout_ms: Number(kbHttp.timeoutMs || 5000),
      project_scope: Array.isArray(wb.projectScope) && wb.projectScope.length > 0 ? wb.projectScope : ['default'],
    },
    adapters: {
      kb: {
        mode: String(kbAdapter.mode || 'obsidian-local'),
        vaultDir: String(kbAdapter.vaultDir || ''),
        http: {
          baseUrl: String(kbHttp.baseUrl || ''),
          tokenFile: String(kbHttp.tokenFile || ''),
          timeoutMs: Number(kbHttp.timeoutMs || 5000),
        },
      },
      session: { mode: String(wb.adapters?.session?.mode || 'manual') },
      mediaProbe: { ffprobe: String(mediaAdapter.ffprobe || '') },
      videoAi: { mode: String(wb.adapters?.videoAi?.mode || 'none') },
      supervisor: {
        mode: String(wb.adapters?.supervisor?.mode || 'auto'),
        serviceName: String(wb.adapters?.supervisor?.serviceName || ''),
      },
    },
    brand: wb.brand || {},
    pages: Array.isArray(wb.pages) ? wb.pages : [],
    route_aliases: wb.routeAliases || {},
    platforms_config: wb.platforms || { use: [], overrides: {} },
    project_scope: Array.isArray(wb.projectScope) && wb.projectScope.length > 0 ? wb.projectScope : ['default'],
    retro_file_prefix: String(wb.retroFilePrefix || '复盘'),
    dispatch: wb.dispatch || {},
    cover: {
      registryPath: String(wb.cover?.registryPath || ''),
      usagePath: String(wb.cover?.usagePath || ''),
      outputRoot: String(wb.cover?.outputRoot || ''),
      chromePath: String(wb.cover?.chromePath || ''),
      defaultTier: String(wb.cover?.defaultTier || 'routine'),
      tierTarget: {
        routinePct: Number(wb.cover?.tierTarget?.routinePct || 90),
        flagshipPct: Number(wb.cover?.tierTarget?.flagshipPct || 10),
        advisoryOnly: true,
      },
    },
    heartbeats: {
      defaultThresholdHours: Number(wb.heartbeats?.defaultThresholdHours || 26),
      tasks: Array.isArray(wb.heartbeats?.tasks) ? wb.heartbeats.tasks : [],
    },
    asset_root: String(wb.assetRoot || ''),
    asset_dirs: Array.isArray(wb.assetDirs) ? wb.assetDirs : [],
    sources: {
      ledger: String(imp.ledger || ''),
      question_pool: String(imp.questionPool || ''),
      chapters_glob_dir: String(imp.chaptersDir || ''),
    },
    ffprobe: String(mediaAdapter.ffprobe || ''),
    bot_names:
      Array.isArray(wb.botNames) && wb.botNames.length > 0
        ? wb.botNames.map((n) => String(n).trim()).filter(Boolean)
        : [...DEFAULT_BOT_NAMES],
    edit_window_days: readEditWindowDays({ publishDetect: wb.publishDetect }),
    publish_detect: {
      enabled: wb.publishDetect?.enabled !== false,
      light_interval_min: 30,
      deep_times: wb.publishDetect?.deep?.slots || ['14:30', '18:30', '21:30', '23:40'],
      settlement_time: wb.publishDetect?.settlementTime || '00:05',
      ego_browser_bin: wb.publishDetect?.deep?.egoBrowserBin || '',
      connectors: wb.publishDetect?.connectors || {},
    },
  };
}

export function loadConfig(
  homeDir = resolveHomeDir(),
  { allowMissingConfig = false, userDir = null, platform = process.platform } = {}
) {
  const wb = loadWorkbenchConfig({ userDir });
  const cfgPath = path.join(homeDir, 'config.json');
  let raw;

  if (!fs.existsSync(cfgPath)) {
    if (!allowMissingConfig && process.env.WB_ALLOW_DEFAULT_CONFIG !== '1') {
      throw new WbError('CONFIG_MISSING', 500, `Config file not found: ${cfgPath}`);
    }
    fs.mkdirSync(homeDir, { recursive: true, mode: 0o700 });
    for (const sub of ['logs', 'exports', 'backups']) {
      fs.mkdirSync(path.join(homeDir, sub), { recursive: true, mode: 0o700 });
    }
    raw = defaultConfig({ admin_sha256: '', readonly_sha256: '', bot_sha256: '' }, { userDir });
  } else {
    if (platform !== 'win32') {
      const st = fs.statSync(cfgPath);
      const mode = st.mode & 0o777;
      if (mode !== 0o600) {
        throw new WbError(
          'CONFIG_PERMS_INVALID',
          500,
          `config.json permissions must be 0600 (got 0${mode.toString(8)})`
        );
      }
    }
    raw = JSON.parse(fs.readFileSync(cfgPath, 'utf8'));
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
      throw new WbError('CONFIG_INVALID', 500, 'config.json must be a JSON object');
    }
    for (const k of Object.keys(raw)) {
      if (!TOP_KEYS.has(k)) {
        throw new WbError('CONFIG_UNKNOWN_KEY', 500, `Unknown key in config.json: ${k}`);
      }
    }
    if (raw.version !== undefined && raw.version !== 1 && raw.version !== 2) {
      throw new WbError('CONFIG_INVALID', 500, `Unsupported config version: ${raw.version}`);
    }
    if (raw.version === undefined) {
      raw.version = raw.schema === 2 ? 2 : 1;
    }
    // 兼容 1.x 迁移保留的顶层 host / port 与 camelCase 认证密钥哈希
    if (!raw.listen && (raw.host !== undefined || raw.port !== undefined)) {
      raw.listen = { host: String(raw.host || '127.0.0.1'), port: Number(raw.port || 8788) };
    }
    if (!raw.allowed_hosts || (Array.isArray(raw.allowed_hosts) && raw.allowed_hosts.length === 0)) {
      if (raw.adminKeyHash || raw.port !== undefined || raw.schema === 2) {
        const p = Number(raw.listen?.port || raw.port || 8788);
        raw.allowed_hosts = ['127.0.0.1', 'localhost', `127.0.0.1:${p}`, `localhost:${p}`];
      }
    }
    if (raw.adminKeyHash || raw.botKeyHash || raw.readonlyKeyHash) {
      raw.keys = {
        admin_sha256: raw.keys?.admin_sha256 || raw.adminKeyHash || '',
        readonly_sha256: raw.keys?.readonly_sha256 || raw.readonlyKeyHash || '',
        bot_sha256: raw.keys?.bot_sha256 || raw.botKeyHash || '',
      };
    }
  }

  if (!raw.listen || raw.listen.host !== '127.0.0.1') {
    throw new WbError('CONFIG_INVALID', 500, 'listen.host must be 127.0.0.1');
  }
  const testPort =
    process.env.WB_TEST_PORT !== undefined
      ? Number(process.env.WB_TEST_PORT)
      : process.env.PORT !== undefined && process.env.PORT !== ''
        ? Number(process.env.PORT)
        : null;
  const rawPort = Number(raw.listen.port);
  if (testPort === null && (!Number.isInteger(rawPort) || rawPort < 1 || rawPort > 65535)) {
    throw new WbError('CONFIG_INVALID', 500, `Invalid listen.port: ${raw.listen.port}`);
  }
  const effectivePort = testPort !== null ? testPort : rawPort;
  if (!Array.isArray(raw.allowed_hosts) || raw.allowed_hosts.length === 0) {
    throw new WbError('CONFIG_INVALID', 500, 'allowed_hosts must be a non-empty array');
  }
  const allowedHosts = new Set(raw.allowed_hosts.map((h) => validateAllowedHost(h)));
  if (testPort !== null) {
    allowedHosts.add(`127.0.0.1:${effectivePort}`);
    allowedHosts.add(`localhost:${effectivePort}`);
  }

  const rawKb = raw.kb && typeof raw.kb === 'object' ? raw.kb : {};
  const wbAdapters = wb.adapters && typeof wb.adapters === 'object' ? wb.adapters : {};
  const rawAdapters = raw.adapters && typeof raw.adapters === 'object' ? raw.adapters : {};

  // 兼容：若 config.json 里填了 kb.base_url 且未显式关闭，自动按 http 模式接入
  const resolvedKbBaseUrl = String(rawKb.base_url || rawAdapters.kb?.http?.baseUrl || wbAdapters.kb?.http?.baseUrl || '').trim();
  const resolvedKbTokenFile = String(rawKb.token_file || rawAdapters.kb?.http?.tokenFile || wbAdapters.kb?.http?.tokenFile || '').trim();
  const resolvedKbVaultDir = String(rawKb.vault_dir || rawAdapters.kb?.vaultDir || wbAdapters.kb?.vaultDir || '').trim();
  let resolvedKbMode = String(rawAdapters.kb?.mode || rawKb.mode || wbAdapters.kb?.mode || '').trim();
  if (!resolvedKbMode) {
    resolvedKbMode = resolvedKbBaseUrl ? 'http' : resolvedKbVaultDir ? 'obsidian-local' : 'none';
  } else if (resolvedKbMode === 'obsidian-local' && resolvedKbBaseUrl && !resolvedKbVaultDir) {
    // 测试环境常只覆写 cfg.kb.base_url 而不改 mode，自动走 http
    resolvedKbMode = 'http';
  }

  const resolvedSessionMode = String(
    rawAdapters.session?.mode || wbAdapters.session?.mode || (resolvedKbMode === 'http' ? 'kb-engine' : 'manual')
  ).trim();

  const resolvedVideoMode = String(
    rawAdapters.videoAi?.mode || wbAdapters.videoAi?.mode || (resolvedKbMode === 'http' ? 'kb-engine' : 'none')
  ).trim();

  const resolvedFfprobe = String(
    raw.ffprobe ?? rawAdapters.mediaProbe?.ffprobe ?? wbAdapters.mediaProbe?.ffprobe ?? ''
  ).trim();

  const resolvedSupervisor = {
    mode: String(rawAdapters.supervisor?.mode || wbAdapters.supervisor?.mode || 'auto').trim(),
    serviceName: String(rawAdapters.supervisor?.serviceName || wbAdapters.supervisor?.serviceName || '').trim(),
  };

  const publishDetect = mergePublishDetectConfig(wb.publishDetect, raw.publish_detect, raw.publishDetect);
  const editWindowDays = readEditWindowDays({
    edit_window_days: raw.edit_window_days ?? publishDetect.editWindowDays,
    automation: raw.automation,
    published_automation: raw.published_automation,
  });
  publishDetect.editWindowDays = editWindowDays;

  const projectScope =
    Array.isArray(raw.project_scope) && raw.project_scope.length > 0
      ? raw.project_scope
      : Array.isArray(rawKb.project_scope) && rawKb.project_scope.length > 0
        ? rawKb.project_scope
        : Array.isArray(wb.projectScope) && wb.projectScope.length > 0
          ? wb.projectScope
          : ['default'];

  const retroFilePrefix = String(raw.retro_file_prefix || wb.retroFilePrefix || '复盘').trim();
  const resolvedBotNames =
    Array.isArray(raw.bot_names) && raw.bot_names.length > 0
      ? raw.bot_names.map((n) => String(n).trim()).filter(Boolean)
      : Array.isArray(wb.botNames) && wb.botNames.length > 0
        ? wb.botNames.map((n) => String(n).trim()).filter(Boolean)
        : [...DEFAULT_BOT_NAMES];
  const dispatchCfg = {
    ...(wb.dispatch || {}),
    ...(raw.dispatch || {}),
  };
  const rawCover = raw.cover && typeof raw.cover === 'object' ? raw.cover : {};
  const wbCover = wb.cover && typeof wb.cover === 'object' ? wb.cover : {};
  const coverCfg = {
    registryPath: String(process.env.WB_COVER_REGISTRY || rawCover.registryPath || wbCover.registryPath || '').trim(),
    usagePath: String(process.env.WB_COVER_USAGE || rawCover.usagePath || wbCover.usagePath || '').trim(),
    outputRoot: String(process.env.WB_COVER_OUTPUT_ROOT || rawCover.outputRoot || wbCover.outputRoot || '').trim(),
    chromePath: String(process.env.WB_CHROME_PATH || process.env.CHROME_PATH || rawCover.chromePath || wbCover.chromePath || '').trim(),
    defaultTier: String(rawCover.defaultTier || wbCover.defaultTier || 'routine').trim() || 'routine',
    tierTarget: {
      routinePct: Number(rawCover.tierTarget?.routinePct ?? wbCover.tierTarget?.routinePct ?? 90),
      flagshipPct: Number(rawCover.tierTarget?.flagshipPct ?? wbCover.tierTarget?.flagshipPct ?? 10),
      advisoryOnly: true,
    },
  };
  const rawHb = raw.heartbeats && typeof raw.heartbeats === 'object' ? raw.heartbeats : {};
  const wbHb = wb.heartbeats && typeof wb.heartbeats === 'object' ? wb.heartbeats : {};
  const envHbHours = Number(process.env.WB_HEARTBEAT_THRESHOLD_HOURS);
  const rawHbHours = Number(
    rawHb.defaultThresholdHours ??
      rawHb.default_threshold_hours ??
      wbHb.defaultThresholdHours ??
      wbHb.default_threshold_hours ??
      26
  );
  const resolvedHbHours =
    Number.isFinite(envHbHours) && envHbHours > 0
      ? envHbHours
      : Number.isFinite(rawHbHours) && rawHbHours > 0
        ? rawHbHours
        : 26;
  const heartbeatsCfg = {
    defaultThresholdHours: resolvedHbHours,
    tasks: Array.isArray(rawHb.tasks) ? rawHb.tasks : Array.isArray(wbHb.tasks) ? wbHb.tasks : [],
  };
  const rawRec = raw.reconcile && typeof raw.reconcile === 'object' ? raw.reconcile : {};
  const wbRec = wb.reconcile && typeof wb.reconcile === 'object' ? wb.reconcile : {};
  const autoVoidRaw = rawRec.autoVoid ?? rawRec.auto_void ?? wbRec.autoVoid ?? wbRec.auto_void;
  const reconcileCfg = {
    autoVoid: autoVoidRaw === undefined ? true : Boolean(autoVoidRaw),
  };

  return {
    ...raw,
    bot_names: resolvedBotNames,
    home_dir: homeDir,
    user_dir: userDir !== null ? userDir : wb._userDir,
    has_user_config: Boolean(wb._hasUserConfig),
    config_path: cfgPath,
    db_path: process.env.WORKBENCH_DB_PATH || raw.db_path || path.join(homeDir, 'workbench.sqlite'),
    exports_dir: path.join(homeDir, 'exports'),
    backups_dir: path.join(homeDir, 'backups'),
    logs_dir: process.env.WORKBENCH_LOG_DIR || raw.logs_dir || path.join(homeDir, 'logs'),
    brand: { ...(wb.brand || {}), ...(raw.brand || {}) },
    pages: Array.isArray(raw.pages) ? raw.pages : wb.pages || [],
    route_aliases: { ...(wb.routeAliases || {}), ...(raw.route_aliases || {}) },
    platforms_config: raw.platforms || wb.platforms || { use: [], overrides: {} },
    listen: { host: '127.0.0.1', port: effectivePort },
    allowed_hosts: [...allowedHosts],
    kb: {
      mode: resolvedKbMode,
      vault_dir: resolvedKbVaultDir,
      base_url: resolvedKbBaseUrl,
      token_file: resolvedKbTokenFile,
      timeout_ms: Number(rawKb.timeout_ms || wbAdapters.kb?.http?.timeoutMs || 5000),
      project_scope: projectScope,
    },
    adapters: {
      kb: {
        mode: resolvedKbMode,
        vaultDir: resolvedKbVaultDir,
        http: {
          baseUrl: resolvedKbBaseUrl,
          tokenFile: resolvedKbTokenFile,
          timeoutMs: Number(rawKb.timeout_ms || wbAdapters.kb?.http?.timeoutMs || 5000),
        },
      },
      session: { mode: resolvedSessionMode },
      mediaProbe: { ffprobe: resolvedFfprobe },
      videoAi: { mode: resolvedVideoMode },
      supervisor: resolvedSupervisor,
    },
    ffprobe: resolvedFfprobe,
    project_scope: projectScope,
    retro_file_prefix: retroFilePrefix,
    dispatch: dispatchCfg,
    cover: coverCfg,
    heartbeats: heartbeatsCfg,
    reconcile: reconcileCfg,
    edit_window_days: editWindowDays,
    publishDetect,
    publish_detect: {
      ...(raw.publish_detect && typeof raw.publish_detect === 'object' ? raw.publish_detect : {}),
      enabled: publishDetect.enabled,
      light_interval_min: Number.isFinite(Number(raw.publish_detect?.light_interval_min))
        ? Math.max(5, Math.min(180, Math.trunc(Number(raw.publish_detect.light_interval_min))))
        : 30,
      deep_times: publishDetect.deep.slots,
      settlement_time: publishDetect.settlementTime,
      ego_browser_bin: publishDetect.deep.egoBrowserBin,
      connectors: publishDetect.connectors,
    },
  };
}
