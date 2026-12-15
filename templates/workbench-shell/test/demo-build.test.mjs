/**
 * 演示构建产物与全模块可拼接性测试（test/demo-build.test.mjs · 批 3）
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import test from 'node:test';
import {
  buildDemoBundle,
  buildFullFrontendConcat,
  FULL_FRONTEND_JS_ORDER,
  PUBLIC_DIR,
} from '../scripts/build-demo.mjs';

test('demo-build: 全部 components/*.js + views/**/*.js + shell.js 剥离模块语法后可单文件解析且零符号冲突', () => {
  const concat = buildFullFrontendConcat();
  assert.ok(concat.length > 50_000, '拼接后的全量前端代码长度异常');
  assert.equal(/^\s*import\s+/m.test(concat), false, '拼接产物残留 import 语句');
  assert.equal(/^\s*export\s+/m.test(concat), false, '拼接产物残留 export 语句');
  // 使用 Node vm.Script 校验完整语法与顶层 let/const/function 零重名冲突
  assert.doesNotThrow(() => new vm.Script(concat, { filename: 'full-frontend-concat.js' }));

  // 确认没有任何 public/components 或 public/views 下的文件漏在 FULL_FRONTEND_JS_ORDER 之外
  const listed = new Set(FULL_FRONTEND_JS_ORDER);
  for (const sub of ['components', 'views']) {
    const walk = (dir) => {
      for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, ent.name);
        if (ent.isDirectory()) walk(full);
        else if (ent.name.endsWith('.js')) {
          const rel = path.relative(PUBLIC_DIR, full).split(path.sep).join('/');
          if (rel === 'components/index.js') continue;
          assert.ok(listed.has(rel), `前端模块 ${rel} 未登记到 FULL_FRONTEND_JS_ORDER`);
        }
      }
    };
    walk(path.join(PUBLIC_DIR, sub));
  }
});

test('demo-build: 生成的离线演示包零模块语法、零外链、零平台字面量、可通过 vm.Script 语法解析', () => {
  const tmpOut = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-demo-test-'));
  try {
    const res = buildDemoBundle(tmpOut);
    assert.equal(res.ok, true);
    for (const f of ['index.html', 'app.js', 'tokens.css', 'app.css', 'mobile.css', 'demo.css']) {
      assert.ok(fs.existsSync(path.join(tmpOut, f)), `缺少演示产物文件：${f}`);
    }
    const demoCss = fs.readFileSync(path.join(tmpOut, 'demo.css'), 'utf8');
    assert.equal(/:root\b/.test(demoCss), false, 'demo.css 不得声明 :root');
    assert.equal(/(#[0-9a-f]{3,8}\b|\brgba?\s*\(|\bhsla?\s*\()/i.test(demoCss), false, 'demo.css 不得含裸色值');
    assert.equal(/https?:\/\//i.test(demoCss), false, 'demo.css 不得含外链');
    const html = fs.readFileSync(path.join(tmpOut, 'index.html'), 'utf8');
    assert.ok(html.includes('<script src="./app.js" defer></script>'), 'index.html 必须使用经典 script 标签以支持 file://');
    assert.ok(!html.includes('type="module"'), 'file:// 演示包不得使用 type="module"');
    assert.ok(!/https?:\/\//i.test(html), '演示包 index.html 不得含外部 URL');

    const appJs = fs.readFileSync(path.join(tmpOut, 'app.js'), 'utf8');
    assert.equal(/^\s*import\s+/m.test(appJs), false);
    assert.equal(/^\s*export\s+/m.test(appJs), false);
    assert.equal(/(douyin|bilibili|xiaohongshu|xhs_|wechat_mp|zhihu_)/i.test(appJs), false);
    assert.equal(new RegExp(`\\b${['XP', 'AN'].join('')}\\b`, 'i').test(appJs), false);
    assert.doesNotThrow(() => new vm.Script(appJs, { filename: 'demo-app.js' }));
  } finally {
    fs.rmSync(tmpOut, { recursive: true, force: true });
  }
});
