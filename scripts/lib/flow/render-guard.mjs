/**
 * flow/render-guard — Flow 原声默认静音的硬约束（设计 R7 §4.9 / A20）
 *
 * 渲染器（hyperframes / remotion）消费 Flow 段时必须：
 *   - <video muted> / <OffthreadVideo muted>；audio:false
 *   - 不得把 flow 的音频接到 Audio track
 * 本模块是渲染前/渲染后的确定性守卫：不依赖人眼。
 */

export const FLOW_ROUTE = 'optional_gen_media';

export function flowSegments(manifest) {
  const segs = Array.isArray(manifest?.segments) ? manifest.segments : [];
  return segs.filter((s) => s && s.visual_route === FLOW_ROUTE);
}

/** 渲染前守卫：所有 Flow 段必须 flow.muted===true 且 audio==='muted' */
export function validateFlowAudioPolicy(manifest) {
  const errors = [];
  for (const seg of flowSegments(manifest)) {
    const sid = seg.id || '(no-id)';
    if (seg.flow?.muted !== true) errors.push({ code: 'FLOW_AUDIO_NOT_MUTED', segmentId: sid, message: `${sid} flow.muted 必须为 true` });
    if (seg.audio !== 'muted') errors.push({ code: 'FLOW_AUDIO_NOT_MUTED', segmentId: sid, message: `${sid} audio 必须为 "muted"` });
  }
  return { ok: errors.length === 0, errors };
}

/** 渲染器拿到的属性：硬编码 muted:true / audio:false（flow.muted!==true 直接抛） */
export function flowVideoProps(seg) {
  if (seg?.flow?.muted !== true) {
    throw Object.assign(new Error(`Flow 段 ${seg?.id || '?'} 未设 flow.muted:true，禁止渲染`), { code: 'FLOW_AUDIO_NOT_MUTED' });
  }
  return { muted: true, audio: false, src: seg.source_file };
}

/**
 * 渲染后 audio_qa 检查：成片音轨里不许有 Flow 原声。
 * mixedFlowAudio=true（或 manifest 里某 Flow 段被接进了音轨）→ 失败。
 */
export function audioQaFlowCheck({ manifest, mixedFlowAudio = false }) {
  const policy = validateFlowAudioPolicy(manifest || { segments: [] });
  if (!policy.ok) return { ok: false, code: 'FLOW_AUDIO_NOT_MUTED', errors: policy.errors };
  if (mixedFlowAudio) return { ok: false, code: 'FLOW_AUDIO_MIXED', errors: [{ code: 'FLOW_AUDIO_MIXED', message: '成片音轨里出现 Flow 原声（应只有口播 + 授权 BGM/音效）' }] };
  return { ok: true };
}
