/**
 * 合规红线引擎单测：三级判定、命中解释、平台规则、自定义检查器、词表覆盖优先级。
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { createEngine, loadLexicon, pickLevel } from '../src/rules/engine.mjs';

const ROOT = process.cwd();

function engineOf(lexicon = loadLexicon({ rootDir: ROOT })) {
  return createEngine({ lexicon, now: () => 1_700_000_000_000 });
}

test('绿色：没有任何命中', () => {
  const engine = engineOf();
  const res = engine.check({ title: '一条普通的经验分享', body: '讲了三个具体做法，没有联系方式。' });
  assert.equal(res.level, 'green');
  assert.deepEqual(res.hits, []);
  assert.equal(res.checkedAt, 1_700_000_000_000);
});

test('黄色：极限词命中，给出规则、行号、片段与原因', () => {
  const engine = engineOf();
  const res = engine.check({ title: '这是全网第一的方法', body: '正文正常' });
  assert.equal(res.level, 'yellow');
  const hit = res.hits.find((h) => h.rule === 'extreme-words');
  assert.ok(hit);
  assert.equal(hit.line, 1);
  assert.match(hit.text, /第一/);
  assert.match(hit.why, /绝对化/);
});

test('红色压过黄色：同时命中时判 red', () => {
  const engine = engineOf();
  const res = engine.check({ title: '全网第一', body: '想要资料加微信：abc12345' });
  assert.equal(res.level, 'red');
  assert.ok(res.hits.some((h) => h.rule === 'contact-wechat-id' && h.level === 'red'));
  assert.ok(res.hits.some((h) => h.rule === 'extreme-words' && h.level === 'yellow'));
  // 行号按「标题 + 正文」合并后的行算，正文从第 2 行起
  assert.equal(res.hits.find((h) => h.rule === 'contact-wechat-id').line, 2);
});

test('站外链接与二维码都判红', () => {
  const engine = engineOf();
  assert.equal(engine.check({ title: 't', body: '详见 https://example.invalid/a' }).level, 'red');
  assert.equal(engine.check({ title: 't', body: '文末有二维码，自己扫' }).level, 'red');
});

test('平台专属规则只在对应平台生效', () => {
  const lexicon = {
    schema: 1,
    version: 'test',
    rules: [
      { id: 'only-douyin', level: 'red', type: 'keyword', words: ['口播'], platforms: ['douyin'] },
    ],
  };
  const engine = engineOf(lexicon);
  assert.equal(engine.check({ title: '口播', platform: 'douyin' }).level, 'red');
  assert.equal(engine.check({ title: '口播', platform: 'zhihu' }).level, 'green');
});

test('自定义检查器可注册，命中结构保持一致', () => {
  const lexicon = { schema: 1, version: 'test', rules: [{ id: 'cover-size', level: 'red', type: 'checker', why: '封面尺寸不合格' }] };
  const engine = engineOf(lexicon);
  engine.registerChecker('cover-size', ({ platform }) =>
    platform === 'douyin' ? [{ line: 1, text: '封面 1080x1920', why: '竖版封面比例不对' }] : []
  );
  const res = engine.check({ title: 'x', platform: 'douyin' });
  assert.equal(res.level, 'red');
  assert.deepEqual(
    { rule: res.hits[0].rule, line: res.hits[0].line, text: res.hits[0].text, why: res.hits[0].why },
    { rule: 'cover-size', line: 1, text: '封面 1080x1920', why: '竖版封面比例不对' }
  );
});

test('词表覆盖：user/lexicon.json 存在时整份替换，不与默认表合并', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lex-'));
  fs.mkdirSync(path.join(dir, 'rules'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'user'), { recursive: true });
  fs.writeFileSync(
    path.join(dir, 'rules', 'default-lexicon.json'),
    JSON.stringify({ schema: 1, version: 'default', rules: [{ id: 'default-word', level: 'red', type: 'keyword', words: ['默认词'] }] })
  );

  const before = loadLexicon({ rootDir: dir });
  assert.equal(before.source, 'default');
  assert.equal(createEngine({ lexicon: before }).check({ title: '默认词' }).level, 'red');

  fs.writeFileSync(
    path.join(dir, 'user', 'lexicon.json'),
    JSON.stringify({ schema: 1, version: 'mine', rules: [{ id: 'my-word', level: 'yellow', type: 'keyword', words: ['我的词'] }] })
  );
  const after = loadLexicon({ rootDir: dir });
  assert.equal(after.source, 'user');
  const engine = createEngine({ lexicon: after });
  assert.equal(engine.check({ title: '我的词' }).level, 'yellow');
  assert.equal(engine.check({ title: '默认词' }).level, 'green', '用户词表生效后默认词不应再命中');
});

test('词表校验：schema / 规则类型 / 正则写错都要报错', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lex-bad-'));
  fs.mkdirSync(path.join(dir, 'rules'), { recursive: true });
  const write = (obj) => fs.writeFileSync(path.join(dir, 'rules', 'default-lexicon.json'), JSON.stringify(obj));

  write({ schema: 2, rules: [] });
  assert.throws(() => loadLexicon({ rootDir: dir }), /schema/);

  write({ schema: 1, rules: [{ id: 'a', type: 'keyword', words: [] }] });
  assert.throws(() => loadLexicon({ rootDir: dir }), /没有 words/);

  write({ schema: 1, rules: [{ id: 'b', type: 'regex', pattern: '(' }] });
  assert.throws(() => loadLexicon({ rootDir: dir }), /编译失败/);

  write({ schema: 1, rules: [{ id: 'c', level: 'purple', type: 'keyword', words: ['x'] }] });
  assert.throws(() => loadLexicon({ rootDir: dir }), /level 不合法/);
});

test('pickLevel：red > yellow > green', () => {
  assert.equal(pickLevel([]), 'green');
  assert.equal(pickLevel([{ level: 'yellow' }]), 'yellow');
  assert.equal(pickLevel([{ level: 'yellow' }, { level: 'red' }]), 'red');
  assert.equal(pickLevel([{ level: 'green' }, { level: 'yellow' }]), 'yellow');
});
