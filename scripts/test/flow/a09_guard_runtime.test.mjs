import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { isDangerousText, isHostAllowed, isUserInControl, DANGER_WORDS } from '../../lib/flow/guard.mjs';
import { redactText, redactEvidence } from '../../lib/flow/ui.mjs';
import { FLOW_DIR, FLOW_LIB_DIR, CLI } from './helpers.mjs';

test('P2-1 危险点击词：upgrade/subscribe/get more/buy/purchase/share/delete 命中，正常控件不误伤', () => {
  for (const w of DANGER_WORDS) assert.equal(isDangerousText(`Click ${w} now`), true, w);
  for (const ok of ['Download', 'Settings', 'Settings trigger', 'Select model family', 'Start generation', 'Omni 1.2 Flash', 'x1', '360p', '16:9']) {
    assert.equal(isDangerousText(ok), false, ok);
  }
  assert.equal(isDangerousText(''), false);
});

test('P2-1 域名白名单：flow/accounts/one 放行，站外拒绝', () => {
  const hosts = ['flow.google.com', 'labs.google', 'accounts.google.com', 'one.google.com'];
  assert.equal(isHostAllowed('https://flow.google.com/project/x', hosts), true);
  assert.equal(isHostAllowed('https://labs.google/fx/tools/flow', hosts), true);
  assert.equal(isHostAllowed('https://accounts.google.com/ServiceLogin', hosts), true);
  assert.equal(isHostAllowed('https://one.google.com/ai/activity', hosts), true);
  assert.equal(isHostAllowed('https://evil.example.com/', hosts), false);
  assert.equal(isHostAllowed('not-a-url', hosts), false);
});

test('P2-1 用户操作让路：ownership!=agent 视为用户占用', () => {
  assert.equal(isUserInControl('agent'), false);
  assert.equal(isUserInControl('user'), true);
  assert.equal(isUserInControl('agentDelegatedToUser'), true);
  assert.equal(isUserInControl(null), false);
});

test('P2-2 文本脱敏：通用侧栏账号结构 / 邮箱 / 动态账号名替换，业务文本不动且源码无硬编码隐私', () => {
  assert.equal(redactText('add\nAlex Rivera\nUltra\ndelete\nsettings_2'), 'add\n[账号]\nUltra\ndelete\nsettings_2');
  assert.equal(redactText('add | Alex R… | Ultra | delete | settings_2'), 'add | [账号] | Ultra | delete | settings_2');
  assert.equal(redactText('demo.user@example.com'), '[邮箱]');
  assert.equal(redactText('Alex Rivera / Alex R… · Ultra', ['Alex Rivera']), '[账号] / [账号] · Ultra');
  assert.equal(redactText('Misty Mountain Lake Sunrise', ['Alex Rivera']), 'Misty Mountain Lake Sunrise');
  // 源码与单测中不得硬编码任何真实个人邮箱
  const scanFiles = [
    CLI,
    ...fs.readdirSync(FLOW_LIB_DIR).filter((x) => x.endsWith('.mjs')).map((x) => path.join(FLOW_LIB_DIR, x)),
    ...fs.readdirSync(path.join(FLOW_DIR, 'test', 'flow')).filter((x) => x.endsWith('.mjs')).map((x) => path.join(FLOW_DIR, 'test', 'flow', x)),
  ];
  for (const f of scanFiles) {
    const content = fs.readFileSync(f, 'utf8');
    assert.equal(/@gmail\.com/i.test(content), false, `${f} 不得硬编码个人邮箱`);
  }
});

test('P2-1 运行时护栏确实接进 ui.mjs（不只看源码有没有这些词）', () => {
  const ui = fs.readFileSync(path.join(FLOW_LIB_DIR, 'ui.mjs'), 'utf8');
  for (const token of ['assertHost(', 'assertSafe(', 'assertSafePoint(', 'assertControl()', 'clickLabel(']) {
    assert.ok(ui.includes(token), `ui.mjs 缺 ${token}`);
  }
  assert.equal(ui.includes('page.click('), false, '仍有未走护栏的 page.click');
  const guard = fs.readFileSync(path.join(FLOW_LIB_DIR, 'guard.mjs'), 'utf8');
  for (const w of DANGER_WORDS) assert.ok(guard.toLowerCase().includes(w), `guard 缺 ${w}`);
});

test('P2-3 redactEvidence 失败时必须删除未脱敏原图并抛 FLOW_REDACT_FAILED（绝不静默保留原图）', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'flow-redact-test-'));
  const rawPng = path.join(dir, 'raw-secret.png');
  fs.writeFileSync(rawPng, Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x01]));
  try {
    assert.throws(
      () => redactEvidence(rawPng, { ffmpegBin: '/nonexistent/ffmpeg-binary-for-test' }),
      (e) => e.code === 'FLOW_REDACT_FAILED',
    );
    assert.equal(fs.existsSync(rawPng), false, '脱敏失败后未脱敏原图不应残留在磁盘');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
