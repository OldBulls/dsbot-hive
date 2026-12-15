import { probeImageSize, scanMp4Faststart } from '../adapters/media/none.mjs';
import {
  FfprobeMediaProbeAdapter,
  isEgoLiteProcessRunning,
  resolveEgoBrowserInfo,
  resolveFfprobeInfo,
  runEgoBrowserNodeScript,
} from '../adapters/media/ffprobe.mjs';
import { LaunchdSupervisorAdapter } from '../adapters/supervisor/launchd.mjs';

export { probeImageSize, scanMp4Faststart, resolveFfprobeInfo, resolveEgoBrowserInfo };

export async function probeVideoStream(absPath, ffprobeBin = '', resolveOpts = {}) {
  const adapter = new FfprobeMediaProbeAdapter({ ffprobe_bin: ffprobeBin }, resolveOpts);
  return adapter.probeVideo(absPath, ffprobeBin);
}

export async function kickstartLaunchd(label) {
  const sup = new LaunchdSupervisorAdapter();
  return sup.restart(label);
}

export function resolveEgoBrowserBin(configured = '', resolveOpts = {}) {
  const info = resolveEgoBrowserInfo(configured, resolveOpts);
  return info.ok ? info.path : null;
}

export async function isEgoLiteRunning(opts = {}) {
  return isEgoLiteProcessRunning(opts);
}

export async function runEgoDetectScript(egoBin, scriptSource, opts = {}) {
  return runEgoBrowserNodeScript(egoBin, scriptSource, opts);
}
