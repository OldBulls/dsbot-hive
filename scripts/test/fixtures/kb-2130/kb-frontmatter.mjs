// 2.13.0 · 轻量 frontmatter 解析（零 YAML 依赖）。解析失败不崩 → 降级为无 frontmatter。
// parseFrontmatter(raw) → {data, body}
function unquote(s) {
  s = s.trim();
  if ((s.startsWith('"') && s.endsWith('"')) || (s.startsWith("'") && s.endsWith("'"))) return s.slice(1, -1);
  return s;
}
function scalar(v) {
  const t = unquote(v);
  if (t === 'true') return true;
  if (t === 'false') return false;
  if (t === 'null' || t === '~' || t === '') return null;
  if (/^-?\d+(\.\d+)?$/.test(t)) return Number(t);
  return t;
}
function parseArray(s) {
  const inner = s.trim().replace(/^\[/, '').replace(/\]$/, '').trim();
  if (!inner) return [];
  return inner.split(',').map((x) => unquote(x)).filter((x) => x !== '');
}

export function parseFrontmatter(raw) {
  const text = String(raw ?? '').replace(/^\uFEFF/, '');
  if (!text.startsWith('---')) return {data: {}, body: text};
  const m = text.match(/^---\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/);
  if (!m) return {data: {}, body: text};
  const block = m[1];
  const body = text.slice(m[0].length);
  const data = {};
  const lines = block.split(/\r?\n/);
  let curKey = null;
  for (const line of lines) {
    if (/^\s*$/.test(line) || /^\s*#/.test(line)) continue;
    const li = line.match(/^\s*-\s+(.*)$/);
    if (li && curKey) {
      if (!Array.isArray(data[curKey])) data[curKey] = [];
      data[curKey].push(unquote(li[1]));
      continue;
    }
    const kv = line.match(/^([A-Za-z0-9_\-]+)\s*:\s*(.*)$/);
    if (!kv) { curKey = null; continue; }
    const key = kv[1];
    const val = kv[2].trim();
    if (val === '') { data[key] = ''; curKey = key; continue; }
    curKey = null;
    if (val.startsWith('[')) data[key] = parseArray(val);
    else data[key] = scalar(val);
  }
  return {data, body};
}

export function fmString(v) {
  if (v === null || v === undefined) return '';
  if (Array.isArray(v)) return v.map((x) => String(x)).join(',');
  return String(v);
}

export function fmScore(v) {
  const n = Number(v);
  if (!Number.isFinite(n)) return null;
  const i = Math.round(n);
  return i >= 1 && i <= 5 ? i : null;
}
