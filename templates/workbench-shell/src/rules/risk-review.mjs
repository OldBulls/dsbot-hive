import fs from 'node:fs';
import path from 'node:path';
import { WbError } from '../http/errors.mjs';
import { sha256Hex } from '../lib/hash.mjs';
import { redactText } from '../lib/log.mjs';
import { isSourceOnlyPlatform, loadLexicon, variantMetaOf } from '../lib/rules-loader.mjs';
import { verifyRegisteredWorkSource } from '../lib/wechat-source-registry.mjs';
import { imagePaths, runComplianceCheck } from './engine.mjs';

const ACTIVE_OR_PUBLISH_STATUSES = new Set(['drafting', 'ready', 'awaiting_publish', 'scheduled', 'published']);

export function assertSourceOnlyPlatformBlocked(platform, { row = null, nextStatus = null, action = 'write', cfg = null, platformRefOnly = false } = {}) {
  const targetPlatform = platform || row?.platform || '';
  const targetIsSourceOnly = isSourceOnlyPlatform(targetPlatform, cfg);
  const rowIsSourceOnly = Boolean(row?.platform && isSourceOnlyPlatform(row.platform, cfg));
  if (!targetIsSourceOnly && !rowIsSourceOnly) return;
  if (!row) {
    throw new WbError('SOURCE_ONLY_PLATFORM', 400, '知乎仅作选题来源，不支持创建分发作品，请转入五平台或由本人独立手写');
  }
  if (platform && row.platform && platform !== row.platform) {
    throw new WbError('SOURCE_ONLY_PLATFORM', 400, '禁止修改仅作选题来源平台的存量记录或将作品平台修改为仅作选题来源的平台');
  }
  if (platformRefOnly && row.status === 'published' && (!nextStatus || nextStatus === row.status)) {
    return;
  }
  const effectiveStatus = nextStatus ?? row.status;
  if (
    action === 'record_live' ||
    (nextStatus !== null && nextStatus !== undefined && nextStatus !== row.status) ||
    ACTIVE_OR_PUBLISH_STATUSES.has(effectiveStatus)
  ) {
    throw new WbError(
      'SOURCE_ONLY_PLATFORM',
      400,
      '知乎仅作选题来源，存量历史记录禁止推进至制作/就绪/待发布/定时/已上线状态，仅支持归入复盘留档（review-archive）或取消选题（cancel-idea）'
    );
  }
}

// 复用现有键值表，独立于会被导入、定时巡检覆盖的合规快照。每条记录绑定实际送审材料。
const key = id => 'risk-review:work:' + id;
function signature(row, cfg) {
  const files = [row.copy_path,row.wechat_html_path,row.video_path,row.native_chapters_path,...imagePaths(row)];
  const stamps = files.filter(Boolean).map(rel => {
    try {
      const s = fs.statSync(path.join(cfg.asset_root,rel));
      return [rel,s.size,s.mtimeMs,s.ctimeMs];
    } catch { return [rel,null]; }
  });
  return sha256Hex(JSON.stringify([row.ext_key,row.platform,row.title,row.short_title,row.desc_text,
    row.cover_path,row.cover_portrait_path,row.assets_json,row.chapters_key,stamps]));
}

export function reviewFields({db,cfg},row) {
  const entry = db.prepare('SELECT value_json FROM workbench_kv WHERE key=?').get(key(row.id));
  const saved = entry && JSON.parse(entry.value_json);
  if (!saved || saved.signature !== signature(row,cfg)) {
    return {risk_review_state:'unchecked',risk_review_note:saved?'材料已变化，请重新复检。':'',risk_review_at:null};
  }
  return {risk_review_state:saved.state,risk_review_note:saved.note,risk_review_at:saved.at};
}

async function machineCheck(ctx,row) {
  const sig = signature(row,ctx.cfg);
  const {level,result} = await runComplianceCheck(row,ctx.cfg);
  const current = ctx.db.prepare('SELECT * FROM works WHERE id=?').get(row.id);
  if (!current || current.version !== row.version || sig !== signature(current,ctx.cfg)) {
    throw new WbError('CONFLICT',409,'预检期间作品有变动，请重新检查');
  }
  return {sig,level,result};
}

function findWork(ctx,id) {
  const row = ctx.db.prepare('SELECT * FROM works WHERE id=?').get(id);
  if (!row) throw new WbError('NOT_FOUND',404,'找不到作品');
  return row;
}

export async function recordRiskReview(ctx,id,{state,note,confirmWarnings=false,version},actor) {
  const row = findWork(ctx,id);
  if (version !== undefined && Number(version) !== row.version) throw new WbError('CONFLICT',409,'作品版本已变化');
  if (!['unchecked','pass','warn','fail'].includes(state) || typeof note !== 'string' || !note.trim() || note.length>500) {
    throw new WbError('INVALID_REQUEST',400,'请选择复检结论并填写不超过 500 字的复检摘要');
  }
  const lex = loadLexicon({userDir:ctx.cfg.user_dir});
  if ([...(lex.privacy_words||[]),...(lex.private_privacy_words||[])].some(w=>note.toLowerCase().includes(w.toLowerCase()))) {
    throw new WbError('INVALID_REQUEST',400,'复检摘要请勿包含凭据或内部地址');
  }
  const {sig,level,result} = await machineCheck(ctx,row);
  if (state==='pass' && (level==='red' || (level==='yellow' && confirmWarnings!==true))) {
    throw new WbError('CONFLICT',409,level==='red'?'机器预检有红灯，不能登记通过':'请先逐项人工复核黄灯并明确确认');
  }
  const at=Date.now();
  const data={state,note:redactText(note.trim()),at,signature:sig,
    warnings:confirmWarnings===true ? sha256Hex(JSON.stringify(result.warnings)) : null};
  ctx.db.exec('BEGIN IMMEDIATE');
  try {
    const update=ctx.db.prepare('UPDATE works SET compliance_level=?, compliance_checked_at=?, compliance_json=?, version=version+1, updated_at=? WHERE id=? AND version=?')
      .run(level,at,JSON.stringify(result),at,id,row.version);
    if (!update.changes) throw new WbError('CONFLICT',409,'作品已变化，请重试');
    ctx.db.prepare('INSERT OR REPLACE INTO workbench_kv(key,value_json,updated_at) VALUES(?,?,?)')
      .run(key(id),JSON.stringify(data),at);
    ctx.audit.record({...actor,action:'work_risk_review',targetType:'work',targetId:id,result:'ok',
      detail:{state,level,manual_warning_confirmation:confirmWarnings===true}});
    ctx.db.exec('COMMIT');
  } catch (error) {
    ctx.db.exec('ROLLBACK');
    throw error;
  }
  return {id,version:row.version+1,compliance_level:level,...reviewFields(ctx,row)};
}

// 只判断预填资格，不负责操作平台或发布。即使旧版快照为绿灯也重新检查。
export async function prefillCheck(ctx,id) {
  const row=findWork(ctx,id);
  const {level,result}=await machineCheck(ctx,row);
  const fields=reviewFields(ctx,row);
  const entry=ctx.db.prepare('SELECT value_json FROM workbench_kv WHERE key=?').get(key(id));
  const manual=entry && JSON.parse(entry.value_json).warnings===sha256Hex(JSON.stringify(result.warnings));
  const reasons=[...result.blocking_issues];
  if (isSourceOnlyPlatform(row.platform, ctx.cfg)) {
    reasons.push('该平台仅作选题来源，不支持草稿预填');
  }
  let sourceStatus = null;
  if (variantMetaOf(row.platform)?.features?.htmlRichText) {
    const srcRes = verifyRegisteredWorkSource(ctx.db, row, ctx.cfg);
    sourceStatus = srcRes.status_label;
    if (!srcRes.ok) reasons.push(...srcRes.reasons);
  }
  if (level==='yellow' && !manual) reasons.push('需要人工核对本次黄灯');
  if (fields.risk_review_state!=='pass') reasons.push('本版语义复检尚未通过');
  return {
    id,
    version:row.version,
    compliance_level:level,
    ...fields,
    ...(sourceStatus ? { source_registry_label: sourceStatus } : {}),
    draft_allowed:!reasons.length,
    reasons,
  };
}

export async function guardDraftTransition(ctx,row,next,{ platformRefOnly = false, statusExplicit = false } = {}) {
  const targetPlatform = next?.platform || row?.platform || '';
  if (isSourceOnlyPlatform(targetPlatform, ctx?.cfg) || (row?.platform && isSourceOnlyPlatform(row.platform, ctx?.cfg))) {
    assertSourceOnlyPlatformBlocked(targetPlatform, {
      row,
      nextStatus: next?.status ?? null,
      action: statusExplicit ? 'transition' : 'write',
      cfg: ctx?.cfg,
      platformRefOnly,
    });
  }
  if (!['awaiting_publish','scheduled'].includes(next.status)) return;
  if (!row) throw new WbError('CONFLICT',409,'请先创建草稿并完成机器预检与语义复检');
  // 状态不变也要检查材料；原路径下更换文件由 prefillCheck 再与送审记录核对。
  if (signature(next,ctx.cfg)!==signature(row,ctx.cfg)) {
    throw new WbError('CONFLICT',409,'请先退回制作状态，保存修改并重新复检');
  }
  // 仅回填已存在的平台编号时，允许旧台账补录。材料仍须一致，且不会赋予预填资格。
  if (platformRefOnly && row.status === next.status) return;
  const result=await prefillCheck(ctx,row.id);
  if (!result.draft_allowed || result.version!==row.version) throw new WbError('CONFLICT',409,'预填检查未通过，请先完成机器预检和语义复检',result.reasons);
}
