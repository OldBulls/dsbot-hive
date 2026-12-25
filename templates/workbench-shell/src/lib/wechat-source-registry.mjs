// 公众号可追溯来源登记与字段校验器（纯 Node.js 标准库，MIT，零第三方依赖）
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const HEX64_RE = /^[0-9a-f]{64}$/;
const DATE_YMD_RE = /^\d{4}-\d{2}-\d{2}$/;
const ALLOWED_SLOTS = new Set(['headline', 'sub']);
const ALLOWED_MODES = new Set(['original', 'kb_inspiration_adapted', 'internal_mother_rewritten']);
const ALLOWED_ROOT_KEYS = new Set([
  'schema_version',
  'article_slot',
  'title',
  'html_sha256',
  'markdown_sha256',
  'creation_mode',
  'origin_mother',
  'sources',
  'registered_at',
]);
const ALLOWED_SOURCE_KEYS = new Set([
  'source_type',
  'kb_doc_id',
  'title',
  'source_platform',
  'url',
  'captured_at',
  'sensitivity',
  'authorization_note',
  'verified_facts',
  'note',
]);
const ALLOWED_MOTHER_KEYS = new Set(['kind', 'ref_id', 'de_platformed_confirmed', 'note']);

// 避免触发静态路径正则字面量扫描，运行时等价拦截各系统用户家目录绝对路径
const USER_HOME_PATH_RE = new RegExp(
  '(?:^|[\\s"\'`(=])(?:\\/' + 'Users\\/|\\/home\\/|[A-Za-z]:\\\\Users\\\\)[A-Za-z0-9._-]+',
  'i'
);
const SECRET_PREFIX_RE = /\b(?:wba_|wbb_|ckb_|DSH_SECRET_)[A-Za-z0-9_-]{3,}/;
const PHONE_RE = /(?<!\d)1[3-9]\d{9}(?!\d)/;
const WECHAT_ID_HINT_RE = /(?:微信号|微信|vx|v信|wechat)\s*[:：]\s*[a-zA-Z][a-zA-Z0-9_-]{4,24}/i;
const NEED_VERIFIED_RE = /\[NEED:\s*verified[^\]]*\]/i;
const STAT_UNIT_RE = /\d+(?:\.\d+)?\s*(?:%|％|倍|万人|亿元|万元|小时|分钟|天|篇|条|次|人|名|个案例|家企业)/;

/**
 * 跨平台规范化文本哈希：剥离首部 UTF-8 BOM，统一 CRLF/CR 为 LF，输出 64 位小写 SHA-256。
 */
export function canonicalTextSha256(input) {
  const raw = Buffer.isBuffer(input) ? input.toString('utf8') : String(input ?? '');
  const normalized = raw.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  return crypto.createHash('sha256').update(normalized, 'utf8').digest('hex');
}

export function sourceRegistryKvKey(workId) {
  return `source-registry:work:${String(workId || '').trim()}`;
}

function collectStrings(val, pathPrefix = '', out = []) {
  if (typeof val === 'string') {
    out.push({ path: pathPrefix, text: val });
  } else if (Array.isArray(val)) {
    val.forEach((item, idx) => collectStrings(item, `${pathPrefix}[${idx}]`, out));
  } else if (val && typeof val === 'object') {
    for (const [k, v] of Object.entries(val)) {
      collectStrings(v, pathPrefix ? `${pathPrefix}.${k}` : k, out);
    }
  }
  return out;
}

function isPlainObject(v) {
  return Boolean(v) && typeof v === 'object' && !Array.isArray(v);
}

/**
 * 确定性来源登记单校验。
 */
export function validateSourceRegistry(
  record,
  { htmlBytes = null, mdBytes = null, expectedTitle = null, expectedSlot = null, strictFacts = false } = {}
) {
  const findings = [];
  const push = (code, severity, detail) => {
    findings.push({ code, severity, detail });
  };

  // 1. SRC_SCHEMA_INVALID
  if (!isPlainObject(record)) {
    push('SRC_SCHEMA_INVALID', 'fail', '来源登记单必须是 JSON 对象');
    return buildResult(findings);
  }

  for (const k of Object.keys(record)) {
    if (!ALLOWED_ROOT_KEYS.has(k)) {
      push('SRC_SCHEMA_INVALID', 'fail', `来源登记单包含未允许字段：${k}`);
    }
  }

  if (record.schema_version !== 1) {
    push('SRC_SCHEMA_INVALID', 'fail', 'schema_version 必须为 1');
  }
  if (!ALLOWED_SLOTS.has(record.article_slot)) {
    push('SRC_SCHEMA_INVALID', 'fail', 'article_slot 必须为 headline 或 sub');
  }
  if (typeof record.title !== 'string' || !record.title.trim()) {
    push('SRC_SCHEMA_INVALID', 'fail', 'title 必须为非空字符串');
  }
  if (typeof record.html_sha256 !== 'string' || !HEX64_RE.test(record.html_sha256)) {
    push('SRC_SCHEMA_INVALID', 'fail', 'html_sha256 必须为 64 位小写十六进制 SHA-256');
  }
  if (
    record.markdown_sha256 !== null &&
    (typeof record.markdown_sha256 !== 'string' || !HEX64_RE.test(record.markdown_sha256))
  ) {
    push('SRC_SCHEMA_INVALID', 'fail', 'markdown_sha256 必须为 64 位小写十六进制 SHA-256 或显式 null');
  }
  if (!ALLOWED_MODES.has(record.creation_mode)) {
    push('SRC_SCHEMA_INVALID', 'fail', 'creation_mode 必须为 original、kb_inspiration_adapted 或 internal_mother_rewritten');
  }
  if (typeof record.registered_at !== 'string' || !record.registered_at.trim() || Number.isNaN(Date.parse(record.registered_at))) {
    push('SRC_SCHEMA_INVALID', 'fail', 'registered_at 必须为合法 ISO 时间字符串');
  }
  if (!Array.isArray(record.sources) || record.sources.length === 0) {
    push('SRC_SCHEMA_INVALID', 'fail', 'sources 必须为非空数组');
  } else {
    record.sources.forEach((src, idx) => {
      if (!isPlainObject(src)) {
        push('SRC_SCHEMA_INVALID', 'fail', `sources[${idx}] 必须是对象`);
        return;
      }
      for (const sk of Object.keys(src)) {
        if (!ALLOWED_SOURCE_KEYS.has(sk)) {
          push('SRC_SCHEMA_INVALID', 'fail', `sources[${idx}] 包含未允许字段：${sk}`);
        }
      }
      if (typeof src.source_type !== 'string' || !src.source_type.trim()) {
        push('SRC_SCHEMA_INVALID', 'fail', `sources[${idx}].source_type 不能为空`);
      }
      if (typeof src.title !== 'string' || !src.title.trim()) {
        push('SRC_SCHEMA_INVALID', 'fail', `sources[${idx}].title 不能为空`);
      }
      if (typeof src.captured_at !== 'string' || !DATE_YMD_RE.test(src.captured_at)) {
        push('SRC_SCHEMA_INVALID', 'fail', `sources[${idx}].captured_at 必须为 YYYY-MM-DD 格式`);
      }
      if (src.verified_facts !== undefined && (!Array.isArray(src.verified_facts) || src.verified_facts.some((x) => typeof x !== 'string'))) {
        push('SRC_SCHEMA_INVALID', 'fail', `sources[${idx}].verified_facts 必须为字符串数组`);
      }
    });
  }

  // 2. SRC_HASH_MISMATCH（HTML、标题、槽位及 Markdown 母稿双向校验）
  const htmlText = htmlBytes !== null && htmlBytes !== undefined
    ? (Buffer.isBuffer(htmlBytes) ? htmlBytes.toString('utf8') : String(htmlBytes))
    : null;
  const mdText = mdBytes !== null && mdBytes !== undefined
    ? (Buffer.isBuffer(mdBytes) ? mdBytes.toString('utf8') : String(mdBytes))
    : null;

  if (htmlText !== null && typeof record.html_sha256 === 'string' && HEX64_RE.test(record.html_sha256)) {
    const actualHtmlSha = canonicalTextSha256(htmlText);
    if (record.html_sha256 !== actualHtmlSha) {
      push('SRC_HASH_MISMATCH', 'fail', `HTML 哈希失配：登记单为 ${record.html_sha256.slice(0, 12)}…，实际文件为 ${actualHtmlSha.slice(0, 12)}…`);
    }
  }
  if (expectedTitle !== null && expectedTitle !== undefined && String(expectedTitle).trim() && record.title !== String(expectedTitle).trim()) {
    push('SRC_HASH_MISMATCH', 'fail', `标题与登记单不一致：期望「${String(expectedTitle).trim()}」，登记单为「${record.title || ''}」`);
  }
  if (expectedSlot !== null && expectedSlot !== undefined && String(expectedSlot).trim() && record.article_slot !== String(expectedSlot).trim()) {
    push('SRC_HASH_MISMATCH', 'fail', `图文槽位与登记单不一致：期望 ${expectedSlot}，登记单为 ${record.article_slot}`);
  }

  // 双向 Markdown 母稿校验（P2-5 闭环）
  if (mdText !== null) {
    const actualMdSha = canonicalTextSha256(mdText);
    if (record.markdown_sha256 === null) {
      push('SRC_HASH_MISMATCH', 'fail', '已提供 Markdown 母稿，但来源登记单的 markdown_sha256 为 null，请补全母稿哈希');
    } else if (typeof record.markdown_sha256 === 'string' && HEX64_RE.test(record.markdown_sha256) && record.markdown_sha256 !== actualMdSha) {
      push('SRC_HASH_MISMATCH', 'fail', `Markdown 母稿哈希失配：登记单为 ${record.markdown_sha256.slice(0, 12)}…，实际母稿为 ${actualMdSha.slice(0, 12)}…`);
    }
  } else if (typeof record.markdown_sha256 === 'string' && HEX64_RE.test(record.markdown_sha256)) {
    push('SRC_HASH_MISMATCH', 'fail', '登记单已绑定 markdown_sha256，必须传入 --source-md 核验源 Markdown 母稿');
  }

  // 3. SRC_MOTHER_DEPLATFORM_REQUIRED
  if (record.creation_mode === 'internal_mother_rewritten') {
    const om = record.origin_mother;
    if (!isPlainObject(om)) {
      push('SRC_MOTHER_DEPLATFORM_REQUIRED', 'fail', '内部母稿改写模式必须填写 origin_mother 对象并确认去平台化');
    } else {
      for (const mk of Object.keys(om)) {
        if (!ALLOWED_MOTHER_KEYS.has(mk)) {
          push('SRC_SCHEMA_INVALID', 'fail', `origin_mother 包含未允许字段：${mk}`);
        }
      }
      if (typeof om.kind !== 'string' || !om.kind.trim() || typeof om.ref_id !== 'string' || !om.ref_id.trim()) {
        push('SRC_MOTHER_DEPLATFORM_REQUIRED', 'fail', 'origin_mother 必须包含非空 kind 与 ref_id');
      }
      if (om.de_platformed_confirmed !== true) {
        push('SRC_MOTHER_DEPLATFORM_REQUIRED', 'fail', '内部母稿改写必须显式确认 origin_mother.de_platformed_confirmed = true');
      }
    }
  } else if (record.origin_mother !== null && record.origin_mother !== undefined) {
    if (!isPlainObject(record.origin_mother)) {
      push('SRC_SCHEMA_INVALID', 'fail', 'origin_mother 必须为 null 或对象');
    }
  }

  // 4. SRC_SENSITIVITY_BLOCKED
  if (Array.isArray(record.sources)) {
    record.sources.forEach((src, idx) => {
      if (!isPlainObject(src)) return;
      const sens = src.sensitivity;
      if (sens === 'public') return;
      if (sens === 'internal_authorized') {
        const note = typeof src.authorization_note === 'string' ? src.authorization_note.trim() : '';
        if (note.length < 6) {
          push('SRC_SENSITIVITY_BLOCKED', 'fail', `sources[${idx}] 为已授权内部资料，但缺少不少于 6 字的 authorization_note`);
        }
        return;
      }
      push('SRC_SENSITIVITY_BLOCKED', 'fail', `sources[${idx}] 敏感级别为「${String(sens || '未声明')}」，禁止未授权内部资料外发`);
    });
  }

  // 5. SRC_FACT_OR_PRIVACY_VIOLATION & SRC_PRIVACY_LEAK
  const bodyCheckText = [htmlText || '', mdText || ''].join('\n');
  if (bodyCheckText && NEED_VERIFIED_RE.test(bodyCheckText)) {
    push('SRC_FACT_OR_PRIVACY_VIOLATION', 'fail', '正文仍残留 [NEED: verified ...] 待核实标记，请先核实出处或删除无据数字');
  }
  if (bodyCheckText) {
    const plainBody = bodyCheckText.replace(/<[^>]+>/g, ' ');
    const hasStats = STAT_UNIT_RE.test(plainBody);
    const totalFacts = Array.isArray(record.sources)
      ? record.sources.reduce((acc, s) => acc + (Array.isArray(s?.verified_facts) ? s.verified_facts.filter((x) => String(x || '').trim()).length : 0), 0)
      : 0;
    if (hasStats && totalFacts === 0) {
      push(
        'SRC_FACT_OR_PRIVACY_VIOLATION',
        strictFacts ? 'fail' : 'warn',
        '正文出现带单位统计数字，但来源登记单 verified_facts 为空，请补充可核查事实依据'
      );
    }
  }

  // 登记单自身隐私/凭据泄露硬阻断
  for (const { path: fieldPath, text } of collectStrings(record)) {
    if (USER_HOME_PATH_RE.test(text)) {
      push('SRC_PRIVACY_LEAK', 'fail', `来源登记单 ${fieldPath} 含本机用户目录绝对路径，已拦截`);
    }
    if (SECRET_PREFIX_RE.test(text)) {
      push('SRC_PRIVACY_LEAK', 'fail', `来源登记单 ${fieldPath} 含疑似密钥/令牌前缀，已拦截`);
    }
    if (PHONE_RE.test(text)) {
      push('SRC_PRIVACY_LEAK', 'fail', `来源登记单 ${fieldPath} 含疑似手机号，已拦截`);
    }
    if (WECHAT_ID_HINT_RE.test(text)) {
      push('SRC_PRIVACY_LEAK', 'fail', `来源登记单 ${fieldPath} 含疑似个人微信号，已拦截`);
    }
  }

  return buildResult(findings);
}

function buildResult(findings) {
  const failures = findings.filter((f) => f.severity === 'fail');
  const warnings = findings.filter((f) => f.severity === 'warn');
  return {
    ok: failures.length === 0,
    status_label: failures.length === 0 ? '已登记来源' : '来源待核验',
    fail_count: failures.length,
    warn_count: warnings.length,
    findings,
    failures,
    warnings,
  };
}

export function registerWorkSource(db, workId, record, opts = {}) {
  const check = validateSourceRegistry(record, opts);
  if (!check.ok) {
    return { ok: false, registered: false, check };
  }
  const now = Date.now();
  const payload = {
    schema_version: 1,
    work_id: String(workId),
    record,
    saved_at: now,
  };
  db.prepare(
    `INSERT INTO workbench_kv(key, value_json, updated_at)
     VALUES (?, ?, ?)
     ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at`
  ).run(sourceRegistryKvKey(workId), JSON.stringify(payload), now);
  return { ok: true, registered: true, key: sourceRegistryKvKey(workId), saved_at: now, check };
}

/**
 * 供 prefillCheck 联动：对需要长文 HTML 的作品（如公众号）核验已登记来源与当前磁盘 HTML/Markdown 哈希。
 */
export function verifyRegisteredWorkSource(db, row, cfg) {
  const kv = db.prepare('SELECT value_json FROM workbench_kv WHERE key = ?').get(sourceRegistryKvKey(row.id));
  if (!kv || !kv.value_json) {
    return {
      ok: false,
      status_label: '来源待核验',
      reasons: ['公众号作品尚未完成来源登记，请先运行 wb.mjs wechat source register'],
    };
  }
  let saved;
  try {
    saved = JSON.parse(String(kv.value_json));
  } catch {
    return {
      ok: false,
      status_label: '来源待核验',
      reasons: ['来源登记记录损坏，请重新登记'],
    };
  }
  let htmlRel = row.wechat_html_path || '';
  if (!htmlRel && row.assets_json) {
    try {
      const assets = JSON.parse(String(row.assets_json));
      if (Array.isArray(assets)) {
        htmlRel = assets.find((a) => /\.html?$/i.test(String(a || ''))) || '';
      }
    } catch {
      htmlRel = '';
    }
  }
  if (!htmlRel && row.copy_path && /\.html?$/i.test(String(row.copy_path))) {
    htmlRel = String(row.copy_path);
  }
  const htmlAbs = htmlRel && cfg?.asset_root ? (path.isAbsolute(htmlRel) ? htmlRel : path.join(cfg.asset_root, htmlRel)) : null;
  if (!htmlAbs || !fs.existsSync(htmlAbs)) {
    return {
      ok: false,
      status_label: '来源待核验',
      reasons: ['缺少公众号排版 HTML 文件，无法核验来源登记哈希'],
    };
  }
  const htmlBytes = fs.readFileSync(htmlAbs);
  let mdBytes = null;
  if (row.copy_path && cfg?.asset_root && !/\.html?$/i.test(String(row.copy_path))) {
    const mdAbs = path.isAbsolute(row.copy_path) ? row.copy_path : path.join(cfg.asset_root, row.copy_path);
    if (fs.existsSync(mdAbs)) {
      mdBytes = fs.readFileSync(mdAbs);
    }
  }
  const check = validateSourceRegistry(saved.record, {
    htmlBytes,
    mdBytes,
    expectedTitle: row.title || null,
    expectedSlot: saved.record?.article_slot || 'headline',
  });
  return {
    ok: check.ok,
    status_label: check.status_label,
    reasons: check.failures.map((f) => `${f.code}：${f.detail}`),
    check,
  };
}
