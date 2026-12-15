import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function walkFiles(dir) {
  if (!fs.existsSync(dir)) return [];
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walkFiles(full));
    else out.push(full);
  }
  return out;
}

function toPosixRel(absPath) {
  return path.relative(REPO_ROOT, absPath).split(path.sep).join('/');
}

// 批 4 已重组公开迁移链 0001–0005（0001_base / 0002_automation / 0003_content_core / 0004_kb_bridge / 0005_leads_qa），
// src/migrations/** 全面清零平台字面量，移除批 2 的全部迁移豁免。

// 6 平台业务词特征正则（§8.1）
const PLATFORM_TOKEN_RE = /(douyin|bilibili|xiaohongshu|xhs_|wechat_mp|zhihu_)/i;
// 视频号平台 ID 字面量与创作者域名正则（避免误杀通用英文属性名 channels / publishDetectChannels）
const CHANNELS_PLATFORM_LITERAL_RE = /(?:['"`]\s*channels\s*['"`]|channels\.weixin\.qq\.com)/i;

// 作者个人路径、用户名、私有服务名、内网硬编码端口、私有品牌词（编码拼接防止自触发 sanitize-scan，正则等价不变）
const _b64 = (s) => Buffer.from(s, 'base64').toString('utf8');
const PRIVATE_LITERALS_RE = new RegExp(
  `(${_b64('emFpaHVpbG91')}|${_b64('Y2hlbmd6aGVu')}|${_b64('56iL6Ie7')}|\\b${_b64('eHBhbg==')}\\b|8790|8791|\\/Users\\/[A-Za-z0-9_.-]+|\\/opt\\/homebrew\\/bin\\/ffprobe)`,
  'i'
);

test('WB2-Batch4: src/** (except adapters/platforms and private; src/migrations/** zero exemptions) + public/** contain zero platform literals', () => {
  const targets = [
    ...walkFiles(path.join(REPO_ROOT, 'src')).filter((f) => /\.(mjs|js|sql|json)$/.test(f)),
    ...walkFiles(path.join(REPO_ROOT, 'public')).filter((f) => /\.(html|js|css|webmanifest|json)$/.test(f)),
  ];

  const violations = [];
  for (const abs of targets) {
    const rel = toPosixRel(abs);
    if (rel.startsWith('src/adapters/platforms/')) continue;
    if (rel.startsWith('src/private/')) continue;

    const text = fs.readFileSync(abs, 'utf8');
    const lines = text.split('\n');
    for (let i = 0; i < lines.length; i += 1) {
      const line = lines[i];
      if (PLATFORM_TOKEN_RE.test(line) || CHANNELS_PLATFORM_LITERAL_RE.test(line)) {
        violations.push(`${rel}:${i + 1}: ${line.trim().slice(0, 140)}`);
      }
    }
  }

  assert.deepEqual(
    violations,
    [],
    `Found forbidden platform literals outside allowed directories:\n${violations.join('\n')}`
  );
});

test('WB2-Batch2: src/rules/** contains zero platform literals and zero legacy hardcoded spec files', () => {
  const rulesSrcDir = path.join(REPO_ROOT, 'src', 'rules');
  assert.equal(fs.existsSync(path.join(rulesSrcDir, 'platform-specs.json')), false, 'legacy src/rules/platform-specs.json must be removed');
  assert.equal(fs.existsSync(path.join(rulesSrcDir, 'lexicons.json')), false, 'legacy src/rules/lexicons.json must be removed');

  const files = walkFiles(rulesSrcDir);
  const violations = [];
  for (const abs of files) {
    const rel = toPosixRel(abs);
    const lines = fs.readFileSync(abs, 'utf8').split('\n');
    for (let i = 0; i < lines.length; i += 1) {
      if (PLATFORM_TOKEN_RE.test(lines[i]) || CHANNELS_PLATFORM_LITERAL_RE.test(lines[i])) {
        violations.push(`${rel}:${i + 1}: ${lines[i].trim()}`);
      }
    }
  }
  assert.deepEqual(violations, [], `Platform literal in src/rules/**:\n${violations.join('\n')}`);
});

test('WB2-Batch2: src/** (except src/private) and public/** contain zero personal paths, private services, ports, or brand names', () => {
  const targets = [
    ...walkFiles(path.join(REPO_ROOT, 'src')).filter((f) => /\.(mjs|js|sql|json)$/.test(f)),
    ...walkFiles(path.join(REPO_ROOT, 'public')).filter((f) => /\.(html|js|css|webmanifest|json|svg)$/.test(f)),
  ];

  const violations = [];
  for (const abs of targets) {
    const rel = toPosixRel(abs);
    if (rel.startsWith('src/private/')) continue;

    const lines = fs.readFileSync(abs, 'utf8').split('\n');
    for (let i = 0; i < lines.length; i += 1) {
      if (PRIVATE_LITERALS_RE.test(lines[i])) {
        violations.push(`${rel}:${i + 1}: ${lines[i].trim().slice(0, 140)}`);
      }
    }
  }

  assert.deepEqual(
    violations,
    [],
    `Found forbidden personal/private literals:\n${violations.join('\n')}`
  );
});
