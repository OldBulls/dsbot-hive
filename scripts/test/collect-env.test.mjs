/**
 * 环境快照单测：密钥只报有无、公开变量照常、快照结构完整。
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { buildSnapshot, summarizeEnv } from '../collect-env.mjs';

test('密钥类变量只报「已设置/未设置」，绝不带值', () => {
  const env = {
    GEMINI_API_KEY: 'sk-should-not-leak-123456',
    OPENAI_API_KEY: '',
    MY_TOKEN: 'tok-should-not-leak',
    DB_PASSWORD: 'pw-should-not-leak',
    SHELL: '/bin/zsh',
    TERM: 'screen',
  };
  const { publicVars, secretVars } = summarizeEnv(env);
  assert.deepEqual(secretVars.map((v) => `${v.name}:${v.set}`).sort(), [
    'DB_PASSWORD:true',
    'GEMINI_API_KEY:true',
    'MY_TOKEN:true',
    'OPENAI_API_KEY:false',
  ]);
  assert.deepEqual(publicVars.map((v) => v.name).sort(), ['SHELL', 'TERM']);
  const text = JSON.stringify({ publicVars, secretVars });
  for (const leaked of ['sk-should-not-leak', 'tok-should-not-leak', 'pw-should-not-leak']) {
    assert.ok(!text.includes(leaked), `不能泄露 ${leaked}`);
  }
});

test('整份快照不包含任何密钥值，且关键段落齐全', () => {
  const env = { GEMINI_API_KEY: 'sk-leak-me-not', SHELL: '/bin/bash' };
  const snapshot = buildSnapshot({ env });
  assert.ok(!snapshot.includes('sk-leak-me-not'));
  for (const section of ['系统：', 'Node：', 'CPU：', '内存：', '当前目录：', 'Shell：', '工具是否可用', '关键路径', '密钥类变量（只报有无，不含值）', '快照结束']) {
    assert.ok(snapshot.includes(section), `快照缺少段落：${section}`);
  }
  assert.match(snapshot, /GEMINI_API_KEY：已设置/);
});
