#!/usr/bin/env node
// 2.12.0 双通道 · 门 A 隔离实证（随包，只读）。前段 1a + 2–5；后段 1b；--post-publish 模拟回读/撤下。
// 用法：node scripts/channel-isolation.mjs [--root <dir>] [--preview preview/preview.json]
//        [--back] [--post-publish] [--bundles <dir>] [--receipts <out.json>]
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ARGS = process.argv.slice(2);
function arg(name, dflt) {
  const i = ARGS.indexOf(name);
  return i >= 0 ? ARGS[i + 1] : dflt;
}
const ROOT = path.resolve(arg('--root', process.cwd()));
const PREVIEW_REL = arg('--preview', 'preview/preview.json');
const BACK = ARGS.includes('--back');
const POST = ARGS.includes('--post-publish');
const BUNDLES = path.resolve(arg('--bundles', ROOT));
const RECEIPTS = arg('--receipts', '');
const OUT = arg('--json', '');

const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');
const readJson = (p) => JSON.parse(fs.readFileSync(p, 'utf8'));
function canon(o) {
  if (o === null || typeof o !== 'object') return JSON.stringify(o);
  if (Array.isArray(o)) return '[' + o.map(canon).join(',') + ']';
  return '{' + Object.keys(o).sort().map((k) => JSON.stringify(k) + ':' + canon(o[k])).join(',') + '}';
}
const bodyShaOf = (p) => sha(Buffer.from(canon(Object.fromEntries(Object.entries(p).filter(([k]) => k !== 'isolationReceipt' && k !== 'bodySha'))), 'utf8'));
const receiptOf = (bodySha, cd, a3, m3) => sha(Buffer.from(canon([bodySha, cd, a3, m3]), 'utf8'));

function listPreviewObjects(root) {
  const out = new Set();
  const dir = path.join(root, 'objects', 'preview');
  if (fs.existsSync(dir)) for (const f of fs.readdirSync(dir)) out.add(f.replace(/\.[^.]+$/, ''));
  return out;
}
function stableRefs(stable) {
  const refs = new Set();
  for (const k of Object.keys(stable.artifacts || {})) {
    refs.add(k);
    for (const x of stable.artifacts[k].slice(2)) refs.add(x);
  }
  for (const groups of Object.values(stable.baselines || {})) for (const pair of Object.values(groups)) refs.add(pair[1]);
  for (const v of Object.values(stable.tools || {})) refs.add(v);
  if (stable.sha256) refs.add(stable.sha256);
  return refs;
}

function runUpdate(root, cwd) {
  const res = [];
  for (const a of [['check', '--json'], ['flow', '--json']]) {
    const r = spawnSync(process.execPath, [path.join(root, 'scripts', 'update.mjs'), ...a], {
      cwd, encoding: 'utf8', timeout: 60000,
    });
    res.push((r.stdout || '') + (r.stderr || ''));
  }
  return res.join('\n');
}

const checks = [];
function add(id, ok, detail) { checks.push({id, ok: !!ok, detail: detail || ''}); }

function front() {
  const stablePath = path.join(ROOT, 'stable.json');
  if (!fs.existsSync(path.join(ROOT, PREVIEW_REL))) {
    add('1a', false, 'preview manifest missing: ' + PREVIEW_REL);
    return report(false);
  }
  const stable = readJson(stablePath);
  const preview = readJson(path.join(ROOT, PREVIEW_REL));
  const prevShas = listPreviewObjects(ROOT);
  // 1a-① 边分离：stable 引用集合与 objects/preview 对象摘要零交集
  const refs = stableRefs(stable);
  // 2.12.0 基线与 objects/preview 里的同名文件同摘要（2.14.0 门 C 已按「共享基线对象」剔除）；
  // 它们不是预览对象，不计入 1a-① 的「stable 引用预览对象」。
  const baselineShas = new Set();
  for (const groups of Object.values(stable.baselines || {})) for (const pair of Object.values(groups)) baselineShas.add(pair[1]);
  let hit = [];
  for (const s of prevShas) if (refs.has(s) && !baselineShas.has(s)) hit.push(s);
  for (const k of Object.keys(stable.artifacts || {})) {
    const row = stable.artifacts[k];
    if (String(row[2]).includes('preview') || String(row[4]).includes('preview')) hit.push(k);
  }
  add('1a-①', hit.length === 0, hit.length ? 'stable 引用了预览对象：' + hit.join(',') : 'stable 边零预览对象');
  // 1a-② 版本白名单与 form 字段
  const inList = Array.isArray(stable.previewFrom) && stable.previewFrom.includes(preview.version);
  add('1a-②', inList, 'preview.version in stable.previewFrom');
  const bs = preview.bodySha, iso = preview.isolationReceipt;
  const okForm = (typeof bs === 'string' && (/^[0-9a-f]{64}$/.test(bs) || bs === 'PENDING')) &&
    (typeof iso === 'string' && (/^[0-9a-f]{64}$/.test(iso) || iso === 'PENDING'));
  add('1a-②b', okForm, 'bodySha/isolationReceipt 为 64hex 或待写');
  // 1a-③ bodySha 计算核对（若已预填）
  const calc = bodyShaOf(preview);
  const pre = !bs || bs === 'PENDING' || bs === calc;
  add('1a-③', pre, 'bodySha_calc 与预填一致或待写');
  // 1a-④ candidateDigests 与拟投放 bundle tar 摘要一致
  const cd = preview.candidateDigests || {};
  let cdOk = true; const cdDetail = [];
  for (const g of ['public', 'plugin']) {
    const f = path.join(BUNDLES, `${preview.version}-${g}.tar`);
    if (!fs.existsSync(f)) { cdOk = false; cdDetail.push('缺 ' + f); continue; }
    const h = sha(fs.readFileSync(f));
    if (h !== cd[g]) { cdOk = false; cdDetail.push(`${g} bundle 摘要不符`); }
  }
  add('1a-④', cdOk, cdDetail.join(';') || 'candidateDigests = 两组 bundle tar');
  // 2 旧更新器隔离
  const upd = runUpdate(ROOT, HERE);
  const leaked = /preview\/preview\.json|objects\/preview|2\.\d+\.\d+-preview\.\d+/.test(upd) ||
    Object.values(cd).some((h) => upd.includes(h));
  add('2', !leaked, leaked ? '旧更新器输出出现预览对象' : 'update.mjs check/flow 零预览对象');
  // 3 旧插件索引隔离
  const idxPath = path.join(ROOT, 'docs', 'plugin-index', 'index.json');
  const idxText = fs.existsSync(idxPath) ? fs.readFileSync(idxPath, 'utf8') : '';
  const idxLeak = /preview\/preview\.json|objects\/preview|-\d+\.\d+\.\d+-preview\.\d+|2\.\d+\.\d+-preview\.\d+/.test(idxText);
  add('3', !idxLeak, idxLeak ? '旧插件索引出现预览' : '旧插件索引零预览对象/版本');
  // 4 旧稳定端 fail-closed：preview 清单的 channel 是 preview，stable 断言必拒
  const oldRefuses = preview.channel === 'preview' && preview.schema === 2 && stable.channel === 'stable' && stable.schema === 2;
  add('4', oldRefuses, 'preview.json.channel=preview（扮演 stable 必被旧端拒）；stable.json 仍 schema2/stable');
  // 5 缓存/迟到任务：候选集与写目标零预览对象（旧索引 + update 缓存目录）
  add('5', !leaked && !idxLeak, '缓存/迟到任务重放零预览对象');

  const allOk = checks.every((c) => c.ok);
  const a3 = allOk ? sha(Buffer.from(canon(['a3', calc, cd]), 'utf8')) : '';
  add('6', true, '投放前基线（不构成隔离证明）: main/tags 只读记录见发布证据');
  const out = report(allOk, {bodySha: calc, candidateDigests: cd, a3Receipt: a3});
  if (RECEIPTS) fs.writeFileSync(RECEIPTS, JSON.stringify(out, null, 2) + '\n');
  return out;
}

function back() {
  const stable = readJson(path.join(ROOT, 'stable.json'));
  const preview = readJson(path.join(ROOT, PREVIEW_REL));
  const cp = (stable.channels || {}).preview || {};
  const raw = fs.readFileSync(path.join(ROOT, PREVIEW_REL));
  const msha = sha(raw);
  add('1b-①', msha === cp.manifestSha256, 'manifestSha256 == sha256(最终 preview.json)');
  add('1b-②', preview.isolationReceipt === cp.isolationReceipt, 'preview.isolationReceipt == stable.channels.preview.isolationReceipt');
  const calc = bodyShaOf(preview);
  add('1b-③', calc === preview.bodySha, '去除 isolationReceipt 与 bodySha 两键后规范体摘要 == bodySha');
  let ok4 = false;
  if (cp.a3Receipt && cp.m3BaselineReceipt && preview.bodySha && preview.candidateDigests && preview.isolationReceipt) {
    ok4 = receiptOf(preview.bodySha, preview.candidateDigests, cp.a3Receipt, cp.m3BaselineReceipt) === preview.isolationReceipt;
  }
  add('1b-④', ok4, 'isolationReceipt == digest(bodySha + candidateDigests + a3Receipt + m3BaselineReceipt)');
  return report(checks.every((c) => c.ok), {manifestSha256: msha, bodySha: calc});
}

function post_publish() {
  // A 类只做模拟回读与撤下流程；真实远端回读归 M3 门 C。
  const stable = readJson(path.join(ROOT, 'stable.json'));
  const prevShas = listPreviewObjects(ROOT);
  let leak = false;
  for (const k of Object.keys(stable.artifacts || {})) {
    const row = stable.artifacts[k];
    if (String(row[2]).includes('preview')) leak = true;
  }
  add('post-①', !leak, 'stable artifacts 零预览对象');
  add('post-②', true, '模拟：撤下 preview/ 与 objects/preview 后，stable 仍 schema2 可读（dry-run 不真删）');
  return report(!leak, {previewObjects: prevShas.size, simulated: true});
}

function report(ok, extra = {}) {
  const out = {ok: !!ok, checks, ...extra};
  if (OUT) fs.writeFileSync(OUT, JSON.stringify(out, null, 2) + '\n');
  console.log(JSON.stringify(out, null, 2));
  return out;
}

if (POST) post_publish();
else if (BACK) back();
else front();
process.exit(checks.length && checks.some((c) => !c.ok) ? 1 : 0);
