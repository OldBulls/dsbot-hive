/**
 * 合规红线引擎（通用层）
 *
 * 设计原则：引擎不认识任何具体违规词，只认「词表接口」。词表整份可覆盖：
 *   rules/default-lexicon.json  默认词表（随母版分发）
 *   user/lexicon.json           存在即**整份替换**（不与默认表合并，避免残留词）
 *
 * 支持三类规则：
 *   keyword  关键词命中
 *   regex    正则命中
 *   checker  自定义检查器（registerChecker 注册，可查外部条件）
 *
 * 三级判定：任一 red → red；否则任一 yellow → yellow；否则 green。
 * 命中结构统一为 { rule, line, text, why }，页面与 API 共用。
 */
import fs from 'node:fs';
import path from 'node:path';
import { nowMs } from '../lib/time.mjs';

export const LEVELS = Object.freeze(['red', 'yellow', 'green']);
const LEVEL_RANK = { green: 0, yellow: 1, red: 2 };
const DEFAULT_FIELDS = ['title', 'body'];
const SNIPPET_MAX = 60;

export function resolveLexiconPath({ rootDir = process.cwd(), userPath = null } = {}) {
  const user = userPath ? path.resolve(userPath) : path.join(rootDir, 'user', 'lexicon.json');
  if (fs.existsSync(user)) return { path: user, source: 'user' };
  const fallback = path.join(rootDir, 'rules', 'default-lexicon.json');
  if (fs.existsSync(fallback)) return { path: fallback, source: 'default' };
  throw new Error('找不到词表：既没有 user/lexicon.json，也没有 rules/default-lexicon.json');
}

export function loadLexicon({ rootDir = process.cwd(), userPath = null } = {}) {
  const resolved = resolveLexiconPath({ rootDir, userPath });
  const raw = JSON.parse(fs.readFileSync(resolved.path, 'utf8'));
  if (!raw || typeof raw !== 'object') throw new Error('词表不是 JSON 对象');
  if (raw.schema !== 1) throw new Error(`词表 schema 必须是 1，实际 ${raw.schema}`);
  if (!Array.isArray(raw.rules)) throw new Error('词表缺少 rules 数组');
  const rules = raw.rules.map((rule) => normalizeRule(rule));
  return { ...raw, rules, source: resolved.source, path: resolved.path };
}

function normalizeRule(raw) {
  const id = String(raw?.id || '').trim();
  if (!id) throw new Error('词表里有规则缺少 id');
  const level = String(raw.level || 'yellow');
  if (!LEVELS.includes(level)) throw new Error(`规则 ${id} 的 level 不合法：${level}`);
  const type = String(raw.type || 'keyword');
  if (!['keyword', 'regex', 'checker'].includes(type)) throw new Error(`规则 ${id} 的 type 不合法：${type}`);
  const rule = {
    id,
    level,
    type,
    why: String(raw.why || ''),
    fields: Array.isArray(raw.fields) && raw.fields.length > 0 ? raw.fields.map(String) : DEFAULT_FIELDS.slice(),
    platforms: Array.isArray(raw.platforms) ? raw.platforms.map(String) : [],
  };
  if (type === 'keyword') {
    const words = Array.isArray(raw.words) ? raw.words.map((w) => String(w)).filter(Boolean) : [];
    if (words.length === 0) throw new Error(`关键词规则 ${id} 没有 words`);
    rule.words = words;
  } else if (type === 'regex') {
    if (!raw.pattern) throw new Error(`正则规则 ${id} 没有 pattern`);
    try {
      rule.regex = new RegExp(String(raw.pattern), String(raw.flags || ''));
    } catch (err) {
      throw new Error(`正则规则 ${id} 编译失败：${String(err?.message || err)}`);
    }
  }
  return rule;
}

function snippet(text) {
  const s = String(text || '').replace(/\s+/g, ' ').trim();
  return s.length > SNIPPET_MAX ? `${s.slice(0, SNIPPET_MAX - 1)}…` : s;
}

function buildLines(text) {
  return String(text || '').split(/\r?\n/);
}

export function pickLevel(hits) {
  let level = 'green';
  for (const hit of hits || []) {
    if (LEVEL_RANK[hit.level] > LEVEL_RANK[level]) level = hit.level;
  }
  return level;
}

/**
 * @param {object} opts
 * @param {object} opts.lexicon   loadLexicon 的返回值
 * @param {string} [opts.now]     便于测试注入时间
 */
export function createEngine({ lexicon, now = () => nowMs() } = {}) {
  if (!lexicon || !Array.isArray(lexicon.rules)) throw new Error('createEngine 需要 loadLexicon 的结果');
  // 允许直接传手写词表：缺 fields/platforms 的规则就地归一化，行为与 loadLexicon 一致
  const normalized = lexicon.rules.every((r) => Array.isArray(r.platforms) && Array.isArray(r.fields))
    ? lexicon
    : { ...lexicon, rules: lexicon.rules.map(normalizeRule) };
  lexicon = normalized;
  const checkers = new Map();

  /** 注册自定义检查器：fn({ fields, platform, rule }) => Array<hit 片段> */
  function registerChecker(id, fn) {
    if (typeof fn !== 'function') throw new Error('检查器必须是函数');
    checkers.set(String(id), fn);
    return api;
  }

  function runRule(rule, { text, platform }) {
    if (rule.type === 'checker') {
      const fn = checkers.get(rule.id);
      if (!fn) return [];
      const raw = fn({ text, platform, rule }) || [];
      return raw.map((hit) => ({
        rule: rule.id,
        level: hit.level || rule.level,
        line: Math.max(0, Math.floor(Number(hit.line) || 0)),
        text: snippet(hit.text),
        why: hit.why || rule.why,
      }));
    }

    const lines = buildLines(text);
    const hits = [];
    for (let i = 0; i < lines.length; i += 1) {
      const line = lines[i];
      if (rule.type === 'keyword') {
        for (const word of rule.words) {
          if (line.includes(word)) {
            hits.push({ rule: rule.id, level: rule.level, line: i + 1, text: snippet(line), why: rule.why });
            break; // 同一行同一个规则只报一次
          }
        }
      } else if (rule.type === 'regex') {
        rule.regex.lastIndex = 0;
        const match = rule.regex.exec(line);
        if (match) {
          hits.push({ rule: rule.id, level: rule.level, line: i + 1, text: snippet(match[0] || line), why: rule.why });
        }
      }
    }
    return hits;
  }

  /**
   * @param {object} input  { title, body, platform }
   * @returns {{ level: 'red'|'yellow'|'green', hits: Array, checkedAt: number }}
   */
  function check(input = {}) {
    const platform = String(input.platform || '');
    const title = String(input.title || '');
    const body = String(input.body || '');
    const text = [title, body].filter((s) => s !== '').join('\n');
    const context = { text, platform };

    const hits = [];
    for (const rule of lexicon.rules) {
      if (rule.platforms.length > 0 && platform && !rule.platforms.includes(platform)) continue;
      hits.push(...runRule(rule, context));
    }
    hits.sort((a, b) => a.line - b.line || a.rule.localeCompare(b.rule));
    return { level: pickLevel(hits), hits, checkedAt: now() };
  }

  const api = {
    lexicon,
    check,
    registerChecker,
    get rules() {
      return lexicon.rules;
    },
  };
  return api;
}
