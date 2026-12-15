import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { ACTION_LABELS, PLATFORM_LABELS, registerDynamicLabels } from '../public/components/i18n.js';
import { formatOpsActionTitle } from '../public/components/format.js';
import { loadLabels } from '../src/lib/rules-loader.mjs';

import { readAllFrontendJs, readAllFrontendCss, countNonTokenBareColorLines } from './helpers/frontend-sources.mjs';

const APP_JS = readAllFrontendJs();
const APP_CSS = readAllFrontendCss();

// 注：原 W170 私有路由 POST /api/ops/video-mode/repair 端到端测试已拆至 src/private/ops-private.test.mjs，
// 确保公开母版不含 src/private/** 时 test/** 全量可运行。

test('W170: formatOpsActionTitle formats video_repair sub-action/target and preserves all other action titles', async () => {
  registerDynamicLabels(loadLabels());
  const fmt = formatOpsActionTitle;

  // All 5 repair actions
  assert.equal(
    fmt({ action: 'video_repair', label_zh: '视频依赖修复', detail: { action: 'recheck', target: null } }),
    '视频依赖修复 · 重新检测'
  );
  assert.equal(
    fmt({ action: 'video_repair', label_zh: '视频依赖修复', detail: { action: 'clean_temp', target: null } }),
    '视频依赖修复 · 清理临时文件'
  );
  assert.equal(
    fmt({ action: 'video_repair', label_zh: '视频依赖修复', detail: { action: 'fetch_models', target: null } }),
    '视频依赖修复 · 下载模型'
  );
  assert.equal(
    fmt({ action: 'video_repair', label_zh: '视频依赖修复', detail: { action: 'ollama_pull', target: null } }),
    '视频依赖修复 · 拉取 Ollama 模型'
  );
  assert.equal(
    fmt({ action: 'video_repair', label_zh: '视频依赖修复', detail: { action: 'install_hint', target: null } }),
    '视频依赖修复 · 生成安装指引'
  );

  // All 6 targets
  assert.equal(
    fmt({ action: 'video_repair', label_zh: '视频依赖修复', detail: { action: 'clean_temp', target: 'ffmpeg' } }),
    '视频依赖修复 · 清理临时文件 · FFmpeg'
  );
  assert.equal(
    fmt({ action: 'video_repair', label_zh: '视频依赖修复', detail: { action: 'install_hint', target: 'rapidocr' } }),
    '视频依赖修复 · 生成安装指引 · RapidOCR'
  );
  assert.equal(
    fmt({ action: 'video_repair', label_zh: '视频依赖修复', detail: { action: 'fetch_models', target: 'whisper' } }),
    '视频依赖修复 · 下载模型 · Whisper'
  );
  assert.equal(
    fmt({ action: 'video_repair', label_zh: '视频依赖修复', detail: { action: 'recheck', target: 'key' } }),
    '视频依赖修复 · 重新检测 · 密钥'
  );
  assert.equal(
    fmt({ action: 'video_repair', label_zh: '视频依赖修复', detail: { action: 'ollama_pull', target: 'ollama' } }),
    '视频依赖修复 · 拉取 Ollama 模型 · Ollama'
  );
  assert.equal(
    fmt({ action: 'video_repair', label_zh: '视频依赖修复', detail: { action: 'install_hint', target: 'cli' } }),
    '视频依赖修复 · 生成安装指引 · 命令行工具'
  );

  // Fallback when detail missing (e.g. failed before audit) and when both missing
  assert.equal(
    fmt({ action: 'video_repair', label_zh: '视频依赖修复', target_id: 'recheck', detail: null }),
    '视频依赖修复 · 重新检测'
  );
  assert.equal(
    fmt({ action: 'video_repair', label_zh: '视频依赖修复', target_id: null, detail: null }),
    '视频依赖修复'
  );

  // Non-video_repair actions must stay 100% unchanged even if detail has action/target fields
  assert.equal(
    fmt({ action: 'video_mode_switch', label_zh: '切换视频画面理解模式', detail: { action: 'recheck', target: 'ffmpeg' } }),
    '切换视频画面理解模式'
  );
  assert.equal(
    fmt({ action: 'import', label_zh: '刷新台账与题池', detail: { targets: ['ledger'] } }),
    '刷新台账与题池'
  );
  assert.equal(
    fmt({ action: 'login_start', label_zh: '发起平台登录', platform: 'douyin', detail: { platform: 'douyin' } }),
    '发起平台登录 · 抖音'
  );
  assert.equal(
    fmt({ action: 'kb_sync', label_zh: '知识库同步', detail: { action: 'recheck' } }),
    '知识库同步'
  );
});

test('W170: frontend auto callers pass { auto: true }, manual buttons stay non-auto, and bare colors stay at 17', () => {
  assert.match(
    APP_JS,
    /const triggerRepair = async \(action, target = null, backendId = null, \{ auto = false \} = \{\}\) => \{/,
    'triggerRepair must accept optional { auto = false }'
  );
  assert.match(APP_JS, /if \(auto\) body\.auto = true;/, 'triggerRepair must attach body.auto = true when auto is true');

  const autoMatches = APP_JS.match(/triggerRepair\('recheck',\s*null,\s*null,\s*\{\s*auto:\s*true\s*\}\)/g) || [];
  assert.equal(autoMatches.length, 2, 'exactly the 2 auto handshake recheck call sites must pass { auto: true }');

  // Manual buttons must NOT pass auto: true
  assert.match(APP_JS, /text: '重新检测',[\s\S]{0,120}triggerRepair\('recheck'\)/);
  assert.match(APP_JS, /text: '清理临时文件',[\s\S]{0,120}triggerRepair\('clean_temp'\)/);
  assert.match(APP_JS, /text: handshakeState === 'verifying' \? '验证中…' : '再试一次',[\s\S]{0,220}triggerRepair\('recheck'\);/);

  // Both action-log renderers must use formatOpsActionTitle(a)
  const titleUses = APP_JS.match(/text: formatOpsActionTitle\(a\)/g) || [];
  assert.equal(titleUses.length, 2, 'both ops page action log and actions dialog must use formatOpsActionTitle(a)');

  // :root outer bare colors unchanged at 17
  // tokens.css 允许定义令牌，其他文件复用变量（除 tokens.css 外裸色值行数 <= 17）
  const bareCount = countNonTokenBareColorLines();
  assert.ok(bareCount <= 17, `除 tokens.css 外裸色值行数不得超过 17（实际 ${bareCount}）`);
});
