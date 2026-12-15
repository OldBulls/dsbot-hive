// 资源仲裁「延后」类错误码的中文文案守卫
//
// 背景：KB 侧的 ResourceArbiter 在内存紧张 / 系统压力高 / 正在出片 / 重型任务占锁时，
// 会把关键帧或 OCR 任务延后，并用 f"KEYFRAMES_DEFERRED_{reason}" 动态拼一个 reason 码
// 写进 ingest_jobs.flags_json。这是一种正常的排队重试（不计失败次数、5 分钟后自动再来），
// 不是故障。
//
// 但工作台侧原先没登记这些码，describeCodeZh 就走了兜底，页面上显示成
// 「出现了未登记的问题（代码 KEYFRAMES_DEFERRED_PRESSURE）」——明知会自愈却吓人。
// 2026-12-13 运维页就是这样把一次成功的深看报成了问题。
//
// 这条测试锁住 8 个码（2 类任务 × 4 种 reason），并要求两端码表一字不差。
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describeCodeZh, suggestActionZh } from '../src/lib/zh-codes.mjs';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));

const KINDS = ['KEYFRAMES', 'OCR'];
const REASONS = ['MEMORY', 'PRESSURE', 'RENDER_ACTIVE', 'HEAVY_BUSY'];
const CODES = KINDS.flatMap((k) => REASONS.map((r) => `${k}_DEFERRED_${r}`));

test('仲裁延后的 8 个动态码都有中文文案，不再落到「未登记」兜底', () => {
  for (const code of CODES) {
    const text = describeCodeZh(code);
    assert.ok(!text.includes('未登记'), `${code} 仍走兜底：${text}`);
    assert.ok(text.includes('排队中'), `${code} 文案应说明是排队：${text}`);
    assert.ok(text.includes('自动'), `${code} 文案应说明会自动补上：${text}`);
  }
});

test('延后类码的动作提示是「无需操作」，不能让用户去修东西', () => {
  for (const code of CODES) {
    const action = suggestActionZh(code);
    assert.ok(
      action.includes('无需操作') || action.includes('自动'),
      `${code} 的动作提示不该让用户处理：${action}`
    );
  }
});

test('真故障码仍要求排查（延后文案不能把真错误也一起软化）', () => {
  const failed = describeCodeZh('KEYFRAMES_FAILED');
  assert.ok(failed.includes('出错'), `KEYFRAMES_FAILED 应保留故障语义：${failed}`);
  assert.ok(suggestActionZh('KEYFRAMES_FAILED').includes('检查'), '真故障仍应给出检查动作');
});

test('前端 i18n.js 与后端 zh-codes.mjs 的码表一字不差', () => {
  const grab = (file) => {
    const src = readFileSync(path.join(root, file), 'utf8');
    const out = {};
    for (const m of src.matchAll(/^\s{2}([A-Z][A-Z0-9_]*):\s*\{\s*text:\s*'([^']*)',\s*action:\s*'([^']*)'\s*\}/gm)) {
      out[m[1]] = { text: m[2], action: m[3] };
    }
    return out;
  };
  const fe = grab('public/components/i18n.js');
  const be = grab('src/lib/zh-codes.mjs');

  for (const code of CODES) {
    assert.ok(fe[code], `前端 i18n.js 缺 ${code}`);
    assert.ok(be[code], `后端 zh-codes.mjs 缺 ${code}`);
    assert.deepEqual(fe[code], be[code], `${code} 两端文案不一致`);
  }
});
