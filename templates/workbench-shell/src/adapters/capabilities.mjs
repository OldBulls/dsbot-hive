import fs from 'node:fs';
import { resolveFfprobeInfo, resolveEgoBrowserInfo } from './media/ffprobe.mjs';

function hasSecretConfigured(connCfg) {
  if (!connCfg || typeof connCfg !== 'object') return false;
  if (connCfg.secretFile && fs.existsSync(String(connCfg.secretFile))) return true;
  if (Array.isArray(connCfg.secretNames) && connCfg.secretNames.length > 0) {
    return connCfg.secretNames.every((nm) => Boolean(process.env[`DSH_SECRET_${nm}`] || process.env[nm]));
  }
  return false;
}

export function countConfiguredPublishDetectChannels(cfg = {}, { egoInfo = null, extraEnabledCount = 0 } = {}) {
  const pd = cfg?.publishDetect || {};
  if (pd.enabled === false) return 0;
  const connectors = pd.connectors && typeof pd.connectors === 'object' ? pd.connectors : {};
  const deepGlobalOn = Boolean(pd.deep?.enabled);
  const egoOk = Boolean(egoInfo?.ok);
  let count = 0;

  for (const conn of Object.values(connectors)) {
    if (!conn || typeof conn !== 'object') continue;
    let enabled = false;
    if (typeof conn.mid === 'string' && conn.mid.trim()) {
      enabled = true;
    } else if ('publishMode' in conn) {
      if (conn.publishMode !== 'masssend' && hasSecretConfigured(conn)) {
        enabled = true;
      }
    } else if (conn.deepEnabled === true && deepGlobalOn && egoOk) {
      enabled = true;
    }
    if (enabled) count += 1;
  }

  return count + Number(extraEnabledCount || 0);
}

export function resolveSupervisorMode(cfg = {}, platform = process.platform) {
  const raw = String(cfg?.adapters?.supervisor?.mode || 'auto').trim();
  if (raw === 'none') return 'none';
  if (raw === 'launchd' || raw === 'systemd' || raw === 'schtasks') return raw;
  if (platform === 'darwin') return 'launchd';
  if (platform === 'linux') return 'systemd';
  if (platform === 'win32') return 'schtasks';
  return 'none';
}

/**
 * §1.4 能力探测：启动时与 /api/system/capabilities 共用。
 */
export async function probeCapabilities(cfg = {}, opts = {}) {
  const resolveOpts = opts.resolveOpts || {};
  const adapters = opts.adapters || null;
  const kbMode = adapters?.kb?.mode || cfg?.adapters?.kb?.mode || (cfg?.kb?.base_url ? 'http' : 'none');
  const sessionMode = adapters?.session?.mode || cfg?.adapters?.session?.mode || 'manual';
  const videoAiMode = adapters?.videoAi?.mode || cfg?.adapters?.videoAi?.mode || 'none';
  const supervisorMode = adapters?.supervisor?.mode || resolveSupervisorMode(cfg, resolveOpts.platform || process.platform);

  const ffprobeBinCfg = cfg?.adapters?.mediaProbe?.ffprobe || cfg?.ffprobe_bin || '';
  const ffprobeInfo = resolveFfprobeInfo(ffprobeBinCfg, resolveOpts);

  const egoBinCfg = cfg?.publishDetect?.deep?.egoBrowserBin || cfg?.publish_detect?.ego_browser_bin || '';
  const egoInfo = resolveEgoBrowserInfo(egoBinCfg, resolveOpts);

  let publishDetectChannels = 0;
  if (typeof opts.countPublishDetectChannels === 'function') {
    publishDetectChannels = Number(opts.countPublishDetectChannels({ cfg, egoInfo }) || 0);
  } else {
    publishDetectChannels = countConfiguredPublishDetectChannels(cfg, { egoInfo });
  }

  return {
    kb: kbMode,
    kbAvailable: adapters?.kb ? Boolean(adapters.kb.available()) : kbMode !== 'none',
    session: sessionMode,
    sessionAvailable: adapters?.session ? Boolean(adapters.session.available()) : sessionMode !== 'manual',
    mediaProbe: ffprobeInfo.ok,
    mediaProbeReason: ffprobeInfo.status,
    bins: {
      ffprobe: ffprobeInfo.path,
      egoBrowser: egoInfo.path,
    },
    egoBrowserReason: egoInfo.status,
    publishDetectChannels,
    videoAi: videoAiMode,
    videoAiAvailable: adapters?.videoAi ? Boolean(adapters.videoAi.available()) : videoAiMode !== 'none',
    supervisor: supervisorMode,
    supervisorAvailable: adapters?.supervisor ? Boolean(adapters.supervisor.available()) : supervisorMode !== 'none',
  };
}
