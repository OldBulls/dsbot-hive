import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ROUTES } from '../src/http/router.mjs';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function walkFiles(dir) {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walkFiles(full));
    else out.push(full);
  }
  return out;
}

test('zero npm dependencies and no node_modules directory', () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, 'package.json'), 'utf8'));
  assert.deepEqual(pkg.dependencies || {}, {});
  assert.deepEqual(pkg.devDependencies || {}, {});
  assert.equal(fs.existsSync(path.join(REPO_ROOT, 'node_modules')), false);
});

test('static route table contains zero publish/auto-post routes', () => {
  const forbidden = /(publish|post_to|submit_draft|auto_post|ego_lite)/i;
  const allowedUndoRoutes = new Set(['/api/works/:id/undo-auto-publish']);
  for (const r of ROUTES) {
    if (allowedUndoRoutes.has(r.pattern)) continue;
    assert.equal(forbidden.test(r.pattern), false, `Forbidden route pattern: ${r.pattern}`);
  }
});

test('outbound network only in kb adapter/publish-detect and child_process only in media/supervisor adapters', () => {
  const srcFiles = walkFiles(path.join(REPO_ROOT, 'src')).filter((f) => f.endsWith('.mjs') && !f.endsWith('.test.mjs'));
  const allowedOutbound = new Set([
    'src/adapters/kb/http.mjs',
    'src/lib/publish-detect.mjs',
  ]);
  const allowedChildProcess = new Set([
    'src/adapters/media/ffprobe.mjs',
    'src/adapters/media/image-ocr.mjs',
    'src/adapters/media/headless-chrome.mjs',
    'src/adapters/supervisor/launchd.mjs',
    'src/adapters/supervisor/systemd.mjs',
    'src/adapters/supervisor/schtasks.mjs',
  ]);
  for (const f of srcFiles) {
    const rel = path.relative(REPO_ROOT, f).split(path.sep).join('/');
    const code = fs.readFileSync(f, 'utf8');
    if (!allowedOutbound.has(rel)) {
      assert.equal(/\bhttp\.request\b|\bhttps\.request\b|\bfetch\(/.test(code), false, `Unexpected outbound HTTP in ${rel}`);
    }
    if (rel === 'src/lib/publish-detect.mjs') {
      assert.ok(code.includes('ALLOWED_OUTBOUND_HOSTS'), 'publish-detect.mjs must enforce ALLOWED_OUTBOUND_HOSTS whitelist');
    }
    if (!allowedChildProcess.has(rel)) {
      assert.equal(/node:child_process/.test(code), false, `Unexpected child_process in ${rel}`);
    }
  }
});

test('frontend has zero innerHTML, zero inline styles, and zero external CDN links', () => {
  const pubFiles = walkFiles(path.join(REPO_ROOT, 'public'));
  const jsFiles = pubFiles.filter((f) => f.endsWith('.js'));
  const cssFiles = pubFiles.filter((f) => f.endsWith('.css'));
  const htmlFiles = pubFiles.filter((f) => f.endsWith('.html'));

  assert.ok(jsFiles.length >= 25, 'Expected split frontend JS modules');
  for (const f of jsFiles) {
    const rel = path.relative(REPO_ROOT, f);
    const code = fs.readFileSync(f, 'utf8');
    assert.equal(/\binnerHTML\b|\bouterHTML\b|\binsertAdjacentHTML\b/.test(code), false, `innerHTML in ${rel}`);
    assert.equal(/\bstyle\s*:|\.style\.|\bstyle\s*=/.test(code), false, `Inline style found in ${rel}`);
    assert.equal(/https?:\/\//.test(code.replace(/http:\/\/www\.w3\.org\/2000\/svg/g, '')), false, `External URL in ${rel}`);
  }
  for (const f of htmlFiles) {
    const rel = path.relative(REPO_ROOT, f);
    const html = fs.readFileSync(f, 'utf8');
    assert.equal(/\bstyle\s*=/.test(html), false, `Inline style found in ${rel}`);
    assert.equal(/https?:\/\//.test(html.replace(/http:\/\/www\.w3\.org\/2000\/svg/g, '')), false, `External URL in ${rel}`);
  }
  for (const f of cssFiles) {
    const rel = path.relative(REPO_ROOT, f);
    const css = fs.readFileSync(f, 'utf8');
    assert.equal(/https?:\/\//.test(css), false, `External URL in ${rel}`);
  }
});
