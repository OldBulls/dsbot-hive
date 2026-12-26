import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import {
  checkWechatArticle,
  checkWechatMulti,
  probeImageDimensions,
} from '../../templates/workbench-shell/src/lib/wechat-format-check.mjs';
import {
  canonicalTextSha256,
  validateSourceRegistry,
} from '../../templates/workbench-shell/src/lib/wechat-source-registry.mjs';
import {
  distributionPlatforms,
  isSourceOnlyPlatform,
  loadLabels,
} from '../../templates/workbench-shell/src/lib/rules-loader.mjs';
import {
  ERROR_CODES_ZH,
  RULE_LABELS,
  SOURCE_REGISTRY_STATE_LABELS,
} from '../../templates/workbench-shell/src/lib/zh-codes.mjs';

const HIVE_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const WB_ROOT = path.join(HIVE_ROOT, 'templates', 'workbench-shell');
const WB_BIN = path.join(WB_ROOT, 'bin', 'wb.mjs');

function crc32(buf) {
  let c = 0xffffffff;
  for (const b of buf) {
    c ^= b;
    for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
  }
  return (c ^ 0xffffffff) >>> 0;
}
function pngChunk(type, data) {
  const head = Buffer.alloc(8);
  head.writeUInt32BE(data.length, 0);
  head.write(type, 4, 'ascii');
  const body = Buffer.concat([head.subarray(4), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body), 0);
  return Buffer.concat([head, data, crc]);
}
function makePng(width, height) {
  const sig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 0;
  const raw = Buffer.alloc((width + 1) * height, 240);
  for (let y = 0; y < height; y++) raw[y * (width + 1)] = 0;
  return Buffer.concat([sig, pngChunk('IHDR', ihdr), pngChunk('IDAT', zlib.deflateSync(raw)), pngChunk('IEND', Buffer.alloc(0))]);
}

function goodHtml(extraBody = '') {
  return [
    '<!doctype html><html><head><meta charset="utf-8"></head><body>',
    '<h2 style="font-size:18px;font-weight:700;">核心流程检查</h2>',
    '<p style="font-size:15px;line-height:1.7;">发布前在本地跑一遍格式检查与来源登记，就能避免带病进草稿箱！</p>',
    '<p style="font-size:15px;line-height:1.7;">整个过程零外网请求、零模型调用，是不是稳妥很多？</p>',
    extraBody,
    '</body></html>',
  ].join('\n');
}

function goodMd() {
  return [
    '## 核心流程检查',
    '',
    '发布前在本地跑一遍格式检查与来源登记，就能避免带病进草稿箱！',
    '',
    '整个过程零外网请求、零模型调用，是不是稳妥很多？',
    '',
  ].join('\n');
}

function goodSource(htmlText, mdText, title = '跨平台测试标题', slot = 'headline') {
  return {
    schema_version: 1,
    article_slot: slot,
    title,
    html_sha256: canonicalTextSha256(htmlText),
    markdown_sha256: mdText === null ? null : canonicalTextSha256(mdText),
    creation_mode: 'kb_inspiration_adapted',
    origin_mother: null,
    sources: [
      {
        source_type: 'kb_doc',
        kb_doc_id: 'doc_01JEXAMPLE0000000000000000',
        title: '公开效率工具方法拆解',
        source_platform: 'wechat',
        url: 'https://mp.weixin.qq.com/s/example-clean',
        captured_at: '2026-12-25',
        sensitivity: 'public',
        verified_facts: ['订阅号每天可群发 1 次'],
      },
    ],
    registered_at: '2026-12-26T01:30:00+08:00',
  };
}

test('w2198 五平台收口规则与母版物理隔离检查（FPW-A06 / FPW-A14）', () => {
  assert.equal(isSourceOnlyPlatform('zhihu'), true);
  assert.equal(isSourceOnlyPlatform('zhihu_article'), true);
  assert.equal(isSourceOnlyPlatform('zhihu_answer'), true);
  assert.equal(isSourceOnlyPlatform('wechat_mp'), false);
  const dist = [...distributionPlatforms()];
  assert.equal(dist.some((p) => p.startsWith('zhihu')), false);
  assert.deepEqual(
    dist.sort(),
    ['bilibili', 'channels', 'douyin', 'wechat_mp', 'xhs_note', 'xhs_video']
  );
  // 公开母版绝不含私有调度或私有用户配置
  assert.equal(fs.existsSync(path.join(WB_ROOT, 'src', 'private')), false);
  assert.equal(fs.existsSync(path.join(WB_ROOT, 'user')), false);
  assert.equal(fs.existsSync(path.join(HIVE_ROOT, 'scripts', 'wechat_mp_draft_push.py')), false);

  // FPW-A06: 学员端知乎 7 天封禁风控警示、五平台分册收口与 58 篇分册对齐校验
  const readHive = (rel) => fs.readFileSync(path.join(HIVE_ROOT, rel), 'utf8');
  const chapters = fs.readdirSync(path.join(HIVE_ROOT, 'references')).filter((f) => f.endsWith('.md'));
  assert.equal(chapters.length, 58);
  for (const ch of chapters) {
    assert.ok(readHive(`references/${ch}`).trimEnd().split('\n').length <= 150, `分册超过 150 行: ${ch}`);
  }
  assert.ok(readHive('references/44-wechat-format-and-source-gate.md').trimEnd().split('\n').length <= 120);
  assert.ok(readHive('SKILL.md').includes('58 篇分册'));
  for (const entry of ['SKILL.md', 'README.md', 'README.en.md', 'README.ja.md', 'README.ko.md']) {
    const txt = readHive(entry);
    assert.ok(txt.includes('references/44-wechat-format-and-source-gate.md'), entry);
    assert.ok(/^(?:## 路由表（共 58 篇分册|├── references\/\s+# 58(?: |개))/m.test(txt), entry);
  }
  for (const docPath of [
    'references/04k-zhihu-anti-ai-rules.md',
    'references/17-playbook/platforms/zhihu.md',
    'references/31-draft-prefill-and-verify.md',
  ]) {
    const txt = readHive(docPath);
    assert.ok(txt.includes('7 天禁言/封禁'), `${docPath} 缺少知乎 7 天封禁警示`);
    assert.ok(txt.includes('本人') && txt.includes('手写'), `${docPath} 缺少本人独立手写边界说明`);
    assert.equal(txt.includes('🎯知乎增长` 写稿前'), false, `${docPath} 不得指导 Bot 写知乎稿`);
    assert.equal(txt.includes('📡社媒运营` 预填草稿前'), false, `${docPath} 不得指导 Bot 预填知乎草稿`);
  }
  const ch34 = readHive('references/34-copy-atomic-blocks.md');
  assert.ok(ch34.includes('STAGE 3 · 五平台轻适配'));
  assert.equal(ch34.includes('zhihu_ai_trace_check.py'), false);
  assert.ok(readHive('references/37-demand-calibration-and-benchmark-gate.md').includes('STAGE 3 · 五平台轻适配'));
});

test('w2198 公众号 12 条格式规则、6 条来源规则与跨平台 CRLF/LF + 中文空格目录 CLI 实测（FPW-A07–A12, A15–A16）', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hive w2198 中文 '));
  try {
    const coverHead = path.join(dir, '头条 封面.png');
    const coverSub = path.join(dir, '次条 封面.png');
    fs.writeFileSync(coverHead, makePng(900, 383));
    fs.writeFileSync(coverSub, makePng(500, 500));
    assert.equal(probeImageDimensions(coverHead).width, 900);
    assert.equal(probeImageDimensions(coverSub).height, 500);

    const lfHtml = goodHtml();
    const crlfHtml = `\uFEFF${lfHtml.replace(/\n/g, '\r\n')}`;
    const lfMd = goodMd();
    const crlfMd = `\uFEFF${lfMd.replace(/\n/g, '\r\n')}`;
    assert.equal(canonicalTextSha256(lfHtml), canonicalTextSha256(crlfHtml));
    assert.equal(canonicalTextSha256(lfMd), canonicalTextSha256(crlfMd));

    const htmlPath = path.join(dir, '正文 排版.html');
    const mdPath = path.join(dir, '母稿 文本.md');
    const srcPath = path.join(dir, '来源 登记.sources.json');
    fs.writeFileSync(htmlPath, crlfHtml, 'utf8');
    fs.writeFileSync(mdPath, crlfMd, 'utf8');
    fs.writeFileSync(srcPath, JSON.stringify(goodSource(lfHtml, lfMd)), 'utf8');

    // 三系统无 shell 执行 wb.mjs wechat preflight（CRLF 文件 + LF 哈希 + 中文空格路径）
    const pre = spawnSync(
      process.execPath,
      [WB_BIN, 'wechat', 'preflight', '--html', htmlPath, '--cover', coverHead, '--sources', srcPath, '--source-md', mdPath, '--title', '跨平台测试标题', '--json'],
      { cwd: WB_ROOT, encoding: 'utf8', shell: false }
    );
    assert.equal(pre.status, 0, pre.stderr || pre.stdout);
    assert.equal(JSON.parse(pre.stdout).ok, true);

    // 改 Markdown 1 字节 -> 双向哈希拦截退出 1
    fs.writeFileSync(mdPath, `${crlfMd}！`, 'utf8');
    const preFail = spawnSync(
      process.execPath,
      [WB_BIN, 'wechat', 'preflight', '--html', htmlPath, '--cover', coverHead, '--sources', srcPath, '--source-md', mdPath, '--title', '跨平台测试标题', '--json'],
      { cwd: WB_ROOT, encoding: 'utf8', shell: false }
    );
    assert.equal(preFail.status, 1);
    assert.ok(preFail.stdout.includes('SRC_HASH_MISMATCH'));

    // 核心负面规则抽验
    const zhHtml = path.join(dir, 'zh.html');
    fs.writeFileSync(zhHtml, goodHtml('<p style="font-size:15px;">谢邀，欢迎来知乎专栏看全文。</p>'), 'utf8');
    assert.ok(checkWechatArticle({ htmlPath: zhHtml, coverPath: coverHead, title: '标题' }).failures.some((f) => f.code === 'WECHAT_DE_ZHIHU'));
    assert.equal(
      checkWechatMulti([
        { html: htmlPath, cover: coverHead, title: '头条' },
        { html: htmlPath, cover: coverSub, title: '次条' },
      ]).ok,
      true
    );
    assert.ok(validateSourceRegistry(goodSource(lfHtml, lfMd), { htmlBytes: Buffer.from(lfHtml), mdBytes: null }).failures.some((f) => f.code === 'SRC_HASH_MISMATCH'));

    // 中文标签核验（FPW-A16）
    const labels = loadLabels();
    assert.ok(ERROR_CODES_ZH.SOURCE_ONLY_PLATFORM?.text);
    for (const code of ['WECHAT_DE_ZHIHU', 'WECHAT_COVER_SPEC', 'WECHAT_IMAGE_INTEGRITY', 'SRC_HASH_MISMATCH', 'SRC_PRIVACY_LEAK']) {
      assert.ok(RULE_LABELS[code] && labels.rules?.[code], code);
    }
    assert.equal(SOURCE_REGISTRY_STATE_LABELS.source_only, '仅作选题来源');

    // W2034 对抗回归（P1-5 / P1-6 / P1-7 / P2-3）
    const hexHtml = path.join(dir, 'hex.html');
    fs.writeFileSync(hexHtml, goodHtml('<p style="font-size:15px;">&#x8c22;&#x9080;，先看结论。</p>'), 'utf8');
    assert.ok(checkWechatArticle({ htmlPath: hexHtml, coverPath: coverHead, title: '标题' }).failures.some((f) => f.code === 'WECHAT_DE_ZHIHU'));

    const cfHtml = path.join(dir, 'cf.html');
    fs.writeFileSync(cfHtml, goodHtml('<p style="font-size:15px;">谢\u2060邀，先看结论。</p>'), 'utf8');
    assert.ok(checkWechatArticle({ htmlPath: cfHtml, coverPath: coverHead, title: '标题' }).failures.some((f) => f.code === 'WECHAT_DE_ZHIHU'));

    const badEntHtml = path.join(dir, 'bad-ent.html');
    fs.writeFileSync(badEntHtml, goodHtml('<p style="font-size:15px;">边界测试 &#999999999; 不抛异常。</p>'), 'utf8');
    assert.ok(checkWechatArticle({ htmlPath: badEntHtml, coverPath: coverHead, title: '标题' }).failures.some((f) => f.code === 'WECHAT_HTML_UNSAFE'));

    const unquotedLinkHtml = path.join(dir, 'unquoted-link.html');
    fs.writeFileSync(unquotedLinkHtml, goodHtml('<p style="font-size:15px;"><a href=https://evil.example/a>外链</a>。</p>'), 'utf8');
    assert.ok(checkWechatArticle({ htmlPath: unquotedLinkHtml, coverPath: coverHead, title: '标题' }).failures.some((f) => f.code === 'WECHAT_NO_EXT_LINK'));

    const emptyHtml = path.join(dir, 'empty.html');
    fs.writeFileSync(emptyHtml, '  \n\t ', 'utf8');
    assert.ok(checkWechatArticle({ htmlPath: emptyHtml, coverPath: coverHead, title: '标题' }).failures.some((f) => f.code === 'WECHAT_HTML_UNSAFE'));

    const divPhHtml = path.join(dir, 'div-ph.html');
    fs.writeFileSync(divPhHtml, goodHtml('<div>[图片1：测试]</div>'), 'utf8');
    assert.ok(checkWechatArticle({ htmlPath: divPhHtml, coverPath: coverHead, imagesDir: dir, title: '标题' }).failures.some((f) => f.code === 'WECHAT_IMAGE_INTEGRITY'));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
