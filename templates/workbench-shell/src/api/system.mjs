import { sendJson } from '../http/errors.mjs';
import { nowMs } from '../lib/time.mjs';
import { readAutoSyncState } from '../lib/auto-sync.mjs';
import { computeAssetVersion } from '../lib/data-version.mjs';
import { evaluateHeartbeats } from '../lib/heartbeats.mjs';
import { probeCapabilities } from '../adapters/capabilities.mjs';
import {
  loadLabels,
  loadPlatformsConfig,
  loadPlatformSpecs,
  resolveQaTableName,
  schemaMeta,
} from '../lib/rules-loader.mjs';

const FALLBACK_ASSET_VERSION = computeAssetVersion();

export function handleHealth(ctx, req, res) {
  sendJson(res, 200, {
    ok: true,
    now: nowMs(),
    version: '2.0.0',
  });
}

export async function handleSystemCapabilities(ctx, req, res) {
  const caps = await probeCapabilities(ctx.cfg, {
    adapters: ctx.adapters || null,
    countPublishDetectChannels:
      ctx.publishDetect && typeof ctx.publishDetect.countEnabledChannels === 'function'
        ? () => ctx.publishDetect.countEnabledChannels()
        : undefined,
  });
  sendJson(res, 200, {
    ok: true,
    ...caps,
  });
}

export function handlePublicConfig(ctx, req, res) {
  const userPlatCfg = ctx.cfg?.platforms_config || ctx.cfg?.platforms || {};
  const platCfg = loadPlatformsConfig({
    userDir: ctx.cfg?.user_dir ?? null,
    overrides: userPlatCfg.overrides || null,
  });
  const specs = loadPlatformSpecs();
  const labels = loadLabels({ userDir: ctx.cfg?.user_dir ?? null });
  const brand = ctx.cfg?.brand || {
    name: '我的工作台',
    subtitle: '内容增长驾驶舱',
    icon: '/icons/favicon.svg',
    iconText: '工',
    greetingName: '',
    themeColor: '#14161a',
  };
  const listen = {
    host: ctx.cfg?.listen?.host || '127.0.0.1',
    port: Number(ctx.cfg?.listen?.port || 8788),
  };
  const supervisorSvc = ctx.cfg?.adapters?.supervisor?.serviceName || '';
  const supervisorMode = ctx.adapters?.supervisor?.mode || ctx.cfg?.adapters?.supervisor?.mode || 'none';
  let supervisorRestartCmd = '';
  if (supervisorMode === 'launchd' && supervisorSvc) {
    supervisorRestartCmd = `launchctl kickstart -k gui/$(id -u)/${supervisorSvc}`;
  } else if (supervisorMode === 'systemd' && supervisorSvc) {
    supervisorRestartCmd = `systemctl --user restart ${supervisorSvc}`;
  }

  const qaDomain = String(platCfg.schema?.qaDomain || '').trim();
  const routeAliases = {
    system: 'ops',
    ...(qaDomain && qaDomain !== 'qa' ? { [qaDomain]: 'qa' } : {}),
    ...(ctx.cfg?.routeAliases && typeof ctx.cfg.routeAliases === 'object' ? ctx.cfg.routeAliases : {}),
  };

  sendJson(res, 200, {
    ok: true,
    schema: 2,
    brand,
    listen,
    pages: Array.isArray(ctx.cfg?.pages) ? ctx.cfg.pages : [],
    routeAliases,
    platforms: {
      use:
        Array.isArray(userPlatCfg.use) && userPlatCfg.use.length > 0
          ? userPlatCfg.use
          : platCfg.families.map((f) => f.id),
      families: platCfg.families || [],
      variants: platCfg.variants || [],
      overrides: userPlatCfg.overrides || {},
      defaultConvertPlatform: platCfg.defaultConvertPlatform || platCfg.variants?.[0]?.id || '',
      defaultConvertLine: platCfg.defaultConvertLine || 'B',
      quickOpenOrder: platCfg.quickOpenOrder || [],
      followerOrder: platCfg.followerOrder || [],
      leadFormVariants: platCfg.leadFormVariants || [],
      extraInspirationSources: platCfg.extraInspirationSources || [],
      ruleDetailAliases: platCfg.ruleDetailAliases || {},
    },
    schemaMeta: platCfg.schema || {},
    platformSpecs: specs,
    labels,
    egoLiteDownloadUrl: platCfg.egoLiteDownloadUrl || 'https://lite.ego.app/',
    externalOpenHint: platCfg.externalOpenHint || '',
    supervisor: {
      mode: supervisorMode,
      restartCmd: supervisorRestartCmd,
    },
  });
}

export async function handleSystemHealth(ctx, req, res) {
  ctx.auth.requireBrowserAuth(req);
  const kbHealth = await ctx.kb.health();

  const outboxCounts = ctx.db
    .prepare('SELECT state, COUNT(*) AS c FROM kb_outbox GROUP BY state')
    .all();
  const outbox = { pending: 0, done: 0, failed: 0 };
  for (const r of outboxCounts) {
    outbox[r.state] = Number(r.c);
  }

  const snaps = ctx.db.prepare('SELECT kind, json, updated_at, updated_by FROM snapshots').all();
  const snapMap = {};
  for (const s of snaps) {
    try {
      snapMap[s.kind] = {
        ...JSON.parse(s.json),
        updated_at: s.updated_at,
        updated_by: s.updated_by,
      };
    } catch {
      snapMap[s.kind] = { updated_at: s.updated_at, updated_by: s.updated_by };
    }
  }

  const meta = schemaMeta();
  const qaTable = resolveQaTableName(ctx.db);
  const worksCount = Number(ctx.db.prepare('SELECT COUNT(*) AS c FROM works').get().c || 0);
  const questionsCount = Number(ctx.db.prepare(`SELECT COUNT(*) AS c FROM ${qaTable}`).get().c || 0);
  const leadsCount = Number(ctx.db.prepare('SELECT COUNT(*) AS c FROM leads').get().c || 0);

  const counts = {
    works: worksCount,
    qa_questions: questionsCount,
    leads: leadsCount,
  };
  if (meta.qaTable && meta.qaTable !== 'qa_questions') {
    counts[meta.qaTable] = questionsCount;
  }

  const payload = {
    ok: true,
    version: '2.0.0',
    now: nowMs(),
    counts,
    kb: kbHealth,
    outbox,
    auto_sync: ctx.autoSync
      ? ctx.autoSync.getStatus()
      : { enabled: true, interval_min: 5, ...readAutoSyncState(ctx.db) },
    schedules: snapMap.schedule_status || { state: 'no_snapshot' },
    heartbeats: evaluateHeartbeats(ctx.db, ctx.cfg, { now: nowMs() }),
    conversion: { state: 'reserved_v2' },
  };
  if (meta.mpSnapshotKey && meta.mpSnapshotKind) {
    payload[meta.mpSnapshotKey] = snapMap[meta.mpSnapshotKind] || { state: 'no_snapshot' };
  }

  sendJson(res, 200, payload);
}

export function handleSystemVersion(ctx, req, res) {
  ctx.auth.requireBrowserAuth(req);
  const qaDomain = schemaMeta().qaDomain || 'qa';
  const defaultDomains = { overview: 1, works: 1, calendar: 1, inspirations: 1, qa: 1, ops: 1 };
  defaultDomains[qaDomain] = 1;
  const snap = ctx.dataVersion
    ? ctx.dataVersion.snapshot()
    : {
        version: 1,
        asset_version: FALLBACK_ASSET_VERSION,
        domains: defaultDomains,
        updated_at: nowMs(),
      };
  sendJson(res, 200, snap);
}
