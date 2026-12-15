import { NoneKbAdapter } from './kb/none.mjs';
import { ObsidianLocalKbAdapter } from './kb/obsidian-local.mjs';
import { HttpKbAdapter } from './kb/http.mjs';
import { ManualSessionAdapter } from './session/manual.mjs';
import { KbEngineSessionAdapter } from './session/kb-engine.mjs';
import { FfprobeMediaProbeAdapter } from './media/ffprobe.mjs';
import { NoneMediaProbeAdapter } from './media/none.mjs';
import { NoneVideoAiAdapter } from './video/none.mjs';
import { KbEngineVideoAiAdapter } from './video/kb-engine.mjs';
import { LaunchdSupervisorAdapter } from './supervisor/launchd.mjs';
import { SystemdSupervisorAdapter } from './supervisor/systemd.mjs';
import { SchtasksSupervisorAdapter } from './supervisor/schtasks.mjs';
import { NoneSupervisorAdapter } from './supervisor/none.mjs';
import { probeCapabilities, resolveSupervisorMode } from './capabilities.mjs';

export function createKbAdapter(cfg = {}, logger = null) {
  const mode = String(cfg?.adapters?.kb?.mode || (cfg?.kb?.base_url ? 'http' : 'none')).trim();
  if (mode === 'http') return new HttpKbAdapter(cfg, logger);
  if (mode === 'obsidian-local') return new ObsidianLocalKbAdapter(cfg, logger);
  return new NoneKbAdapter(cfg, logger);
}

export function createSessionAdapter(cfg = {}, kbOrGetter = null) {
  const kb = typeof kbOrGetter === 'function' ? kbOrGetter() : kbOrGetter;
  const rawMode = cfg?.adapters?.session?.mode;
  const mode = String(rawMode || (kb && kb.mode === 'http' ? 'kb-engine' : 'manual')).trim();
  if (mode === 'kb-engine' && kb && kb.mode === 'http') {
    return new KbEngineSessionAdapter(kbOrGetter);
  }
  return new ManualSessionAdapter(cfg);
}

export function createMediaProbeAdapter(cfg = {}, resolveOpts = {}) {
  const mode = String(cfg?.adapters?.mediaProbe?.mode || 'ffprobe').trim();
  if (mode === 'none') return new NoneMediaProbeAdapter();
  return new FfprobeMediaProbeAdapter(cfg, resolveOpts);
}

export function createVideoAiAdapter(cfg = {}, kbOrGetter = null) {
  const kb = typeof kbOrGetter === 'function' ? kbOrGetter() : kbOrGetter;
  const rawMode = cfg?.adapters?.videoAi?.mode;
  const mode = String(rawMode || (kb && kb.mode === 'http' ? 'kb-engine' : 'none')).trim();
  if (mode === 'kb-engine' && kb && kb.mode === 'http') {
    return new KbEngineVideoAiAdapter(kbOrGetter);
  }
  return new NoneVideoAiAdapter(cfg);
}

export function createSupervisorAdapter(cfg = {}) {
  const mode = resolveSupervisorMode(cfg);
  if (mode === 'launchd') return new LaunchdSupervisorAdapter(cfg);
  if (mode === 'systemd') return new SystemdSupervisorAdapter(cfg);
  if (mode === 'schtasks') return new SchtasksSupervisorAdapter(cfg);
  return new NoneSupervisorAdapter();
}

export function createAdapters(cfg = {}, logger = null, resolveOpts = {}, getKb = null) {
  const kb = createKbAdapter(cfg, logger);
  const kbGetter = typeof getKb === 'function' ? () => getKb() || kb : () => kb;
  const session = createSessionAdapter(cfg, kbGetter);
  const mediaProbe = createMediaProbeAdapter(cfg, resolveOpts);
  const videoAi = createVideoAiAdapter(cfg, kbGetter);
  const supervisor = createSupervisorAdapter(cfg);
  return { kb, session, mediaProbe, videoAi, supervisor };
}

export { probeCapabilities };
