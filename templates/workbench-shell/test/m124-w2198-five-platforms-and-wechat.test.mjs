import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import zlib from 'node:zlib';
import { spawnSync, execFile } from 'node:child_process';
import { createTestEnv, httpRequest, loginRole } from './helpers.mjs';
import { todayShanghai } from '../src/lib/time.mjs';
import { loadLabels } from '../src/lib/rules-loader.mjs';
import {
  checkWechatArticle,
  checkWechatMulti,
  probeImageDimensions,
} from '../src/lib/wechat-format-check.mjs';
import {
  canonicalTextSha256,
  validateSourceRegistry,
  registerWorkSource,
} from '../src/lib/wechat-source-registry.mjs';
import { prefillCheck } from '../src/rules/risk-review.mjs';
import {
  ERROR_CODES_ZH,
  RULE_LABELS,
  SOURCE_REGISTRY_STATE_LABELS,
} from '../src/lib/zh-codes.mjs';

const WB_ROOT = path.resolve(import.meta.dirname, '..');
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
function makePngBuffer(width, height) {
  const sig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 0;
  const raw = Buffer.alloc((width + 1) * height, 240);
  for (let y = 0; y < height; y++) raw[y * (width + 1)] = 0;
  const idat = zlib.deflateSync(raw);
  return Buffer.concat([sig, pngChunk('IHDR', ihdr), pngChunk('IDAT', idat), pngChunk('IEND', Buffer.alloc(0))]);
}

function execFileAsync(cmd, args, opts) {
  return new Promise((resolve) => {
    execFile(cmd, args, opts, (err, stdout, stderr) => {
      resolve({ status: err ? (typeof err.code === 'number' ? err.code : 1) : 0, stdout: stdout || '', stderr: stderr || '' });
    });
  });
}

function makeGoodHtml({ extraBody = '', withPlaceholders = 0 } = {}) {
  const placeholders = Array.from({ length: withPlaceholders }, (_, i) =>
    `<p style="margin:12px 0;">[图片 ${i + 1}：配图说明]</p>`
  ).join('\n');
  return [
    '<!doctype html>',
    '<html><head><meta charset="utf-8"></head><body>',
    '<h2 style="font-size:18px;font-weight:700;">第一步：先梳理清楚核心流程</h2>',
    '<p style="font-size:15px;line-height:1.7;">我们在实际推进内容生产时，先把流程拆成固定检查项，就能减少返工！</p>',
    placeholders,
    '<p style="font-size:15px;line-height:1.7;">每完成一步就做一次本地校验，确认无误后再进入草稿箱，是不是稳妥很多？</p>',
    extraBody,
    '</body></html>',
  ].join('\n');
}

function makeGoodMd() {
  return [
    '## 第一步：先梳理清楚核心流程',
    '',
    '我们在实际推进内容生产时，先把流程拆成固定检查项，就能减少返工！',
    '',
    '每完成一步就做一次本地校验，确认无误后再进入草稿箱，是不是稳妥很多？',
    '',
  ].join('\n');
}

function makeSourceRecord({ htmlText, mdText = null, title = '公众号标准测试标题', slot = 'headline', overrides = {} }) {
  return {
    schema_version: 1,
    article_slot: slot,
    title,
    html_sha256: canonicalTextSha256(Buffer.from(htmlText, 'utf8')),
    markdown_sha256: mdText !== null ? canonicalTextSha256(Buffer.from(mdText, 'utf8')) : null,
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
    ...overrides,
  };
}

function startMockKb(initialDocs) {
  const docs = { ...initialDocs };
  const server = http.createServer((req, res) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf8');
      const body = raw ? JSON.parse(raw) : null;
      if (req.url.startsWith('/api/v1/inspirations')) {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ items: Object.values(docs) }));
        return;
      }
      const getM = /^\/api\/v1\/docs\/([^/?]+)$/.exec(req.url);
      if (getM && req.method === 'GET') {
        const d = docs[decodeURIComponent(getM[1])];
        if (!d) {
          res.writeHead(404, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: { code: 'NOT_FOUND' } }));
          return;
        }
        res.writeHead(200, { 'Content-Type': 'application/json', ETag: `"${d.content_sha256}"` });
        res.end(JSON.stringify({ doc_id: d.doc_id, frontmatter: { title: d.title }, content_sha256: d.content_sha256 }));
        return;
      }
      const wfM = /^\/api\/v1\/docs\/([^/?]+)\/workflow$/.exec(req.url);
      if (wfM && req.method === 'PATCH') {
        const docId = decodeURIComponent(wfM[1]);
        const d = docs[docId];
        if (d) {
          d.converted_to_topic = Boolean(body.converted_to_topic);
          d.linked_work_id = body.linked_work_id || null;
        }
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ doc_id: docId, content_sha256: 'sha_after' }));
        return;
      }
      res.writeHead(404, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: { code: 'NOT_FOUND' } }));
    });
  });
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      resolve({
        baseUrl: `http://127.0.0.1:${port}/api/v1`,
        close: () => new Promise((r) => server.close(r)),
      });
    });
  });
}

test('FPW-A02: autoPickInspirations 零知乎建题，知乎来源转五平台，显式 --platforms zhihu_article 拒绝', async () => {
  const nowIso = new Date().toISOString();
  const kb = await startMockKb({
    doc_zh_1: {
      doc_id: 'doc_zh_1',
      title: '卖课防盗网盘方案拆解与自动化部署实践',
      summary: '针对讲师课程防盗、退群断权、网盘成本控制的完整架构经验。',
      source_platform: 'zhihu',
      media_kind: 'text',
      value_score: 5,
      captured_at: nowIso,
      content_sha256: 'sha_zh_1',
    },
    doc_wx_1: {
      doc_id: 'doc_wx_1',
      title: '用 AI 自动化搭企业知识库的三步避坑指南',
      summary: '结合 AI 知识库工作流与网盘资料管理的真实项目拆解。',
      source_platform: 'wechat',
      media_kind: 'text',
      value_score: 5,
      captured_at: nowIso,
      content_sha256: 'sha_wx_1',
    },
  });
  const env = await createTestEnv({ kbBaseUrl: kb.baseUrl });
  try {
    const cli = (...args) =>
      execFileAsync(process.execPath, [WB_BIN, 'inspiration', 'auto-pick', ...args], {
        cwd: WB_ROOT,
        encoding: 'utf8',
        env: {
          ...process.env,
          WB_HOME: env.tmpDir,
          WORKBENCH_DB_PATH: env.cfg.db_path,
          WB_USER_DIR: env.userDir,
          KB_BASE_URL: kb.baseUrl,
        },
      });

    const okRun = await cli('--limit', '5', '--min-grade', 'C');
    assert.equal(okRun.status, 0, okRun.stderr);
    const parsed = JSON.parse(okRun.stdout);
    const pickedList = parsed.created || parsed.items || parsed.picked || [];
    assert.ok(pickedList.length >= 1, `应至少转出 1 条五平台选题，实际：${okRun.stdout}`);
    for (const p of pickedList) {
      assert.equal(String(p.platform).startsWith('zhihu'), false, `不得转出知乎平台：${p.platform}`);
    }

    const badRun = await cli('--platforms', 'zhihu_article', '--limit', '2');
    assert.notEqual(badRun.status, 0);
    assert.ok((badRun.stderr + badRun.stdout).includes('SOURCE_ONLY_PLATFORM'));
  } finally {
    await env.cleanup();
    await kb.close();
  }
});

test('FPW-A03 & FPW-A04: 写入口全面阻断知乎建稿与存量防复活 + 只读台账与归档放行 + 队列零知乎零派单', async () => {
  const nowIso = new Date().toISOString();
  const today = todayShanghai();
  const kb = await startMockKb({
    doc_conv_1: {
      doc_id: 'doc_conv_1',
      title: '测试转选题素材',
      summary: '用于验证知乎平台拦截',
      source_platform: 'zhihu',
      media_kind: 'text',
      captured_at: nowIso,
      content_sha256: 'sha_conv_1',
    },
  });
  const env = await createTestEnv({ kbBaseUrl: kb.baseUrl });
  try {
    const { port, keys, app } = env;
    const { db } = app.ctx;
    const admin = await loginRole(port, keys.adminKey);
    const botHeaders = { Authorization: `Bearer ${keys.botKey}`, 'X-Bot-Name': 'shiyi' };
    const uiHeaders = {
      Cookie: admin.cookie,
      Origin: `http://127.0.0.1:${port}`,
      'X-CSRF-Token': admin.csrf,
    };

    const convBad = await httpRequest({
      port,
      method: 'POST',
      path: '/api/kb/inspirations/doc_conv_1/convert',
      headers: { ...uiHeaders, 'Idempotency-Key': 'fpw_a03_conv' },
      body: { platform: 'zhihu_article', line: 'B' },
    });
    assert.equal(convBad.status, 400);
    assert.equal(convBad.json.error.code, 'SOURCE_ONLY_PLATFORM');

    const upsertBad = await httpRequest({
      port,
      method: 'POST',
      path: '/api/bot/works',
      headers: { ...botHeaders, 'Idempotency-Key': 'fpw_a03_upsert' },
      body: { ext_key: 'fpw:zh_new', platform: 'zhihu_answer', line: 'B', title: '禁止新建知乎', status: 'idea' },
    });
    assert.equal(upsertBad.status, 400);
    assert.equal(upsertBad.json.error.code, 'SOURCE_ONLY_PLATFORM');

    const now = Date.now();
    const ins = db.prepare(
      `INSERT INTO works(id, ext_key, platform, line, title, status, plan_date, published_at, review_archived, version, created_by, created_at, updated_at)
       VALUES (?, ?, ?, 'B', ?, ?, ?, ?, 0, 1, 'admin', ?, ?)`
    );
    const idZhPub = '01M9FPW0000000000000000001';
    const idZhDraft = '01M9FPW0000000000000000002';
    const idZhIdea = '01M9FPW0000000000000000003';
    const idDyDraft = '01M9FPW0000000000000000004';
    const idDyIdea = '01M9FPW0000000000000000005';
    ins.run(idZhPub, 'ext:zh_pub', 'zhihu_article', '历史已发知乎', 'published', today, now, now, now);
    ins.run(idZhDraft, 'ext:zh_draft', 'zhihu_article', '历史撰稿知乎', 'drafting', today, null, now, now);
    ins.run(idZhIdea, 'ext:zh_idea', 'zhihu_article', '历史选题知乎', 'idea', today, null, now, now);
    ins.run(idDyDraft, 'ext:dy_draft', 'douyin', '对照抖音草稿', 'drafting', today, null, now, now);
    ins.run(idDyIdea, 'ext:dy_idea', 'douyin', '对照抖音选题', 'idea', today, null, now, now);

    assert.equal((await httpRequest({ port, path: '/api/works', headers: { Cookie: admin.cookie } })).status, 200);
    assert.equal((await httpRequest({ port, path: '/api/overview', headers: { Cookie: admin.cookie } })).status, 200);
    assert.equal((await httpRequest({ port, path: '/api/zhihu/questions', headers: { Cookie: admin.cookie } })).status, 200);

    for (const status of ['ready', 'awaiting_publish', 'published']) {
      const rUi = await httpRequest({
        port,
        method: 'PATCH',
        path: `/api/works/${idZhDraft}`,
        headers: { ...uiHeaders, 'If-Match': '1' },
        body: { status },
      });
      assert.equal(rUi.status, 400);
      assert.equal(rUi.json.error.code, 'SOURCE_ONLY_PLATFORM');
    }
    const rSched = await httpRequest({
      port,
      method: 'PATCH',
      path: `/api/works/${idZhDraft}`,
      headers: { ...uiHeaders, 'If-Match': '1' },
      body: { status: 'scheduled', scheduled_at: now + 3600_000 },
    });
    assert.equal(rSched.status, 400);
    assert.equal(rSched.json.error.code, 'SOURCE_ONLY_PLATFORM');

    const rBotPatch = await httpRequest({
      port,
      method: 'PATCH',
      path: `/api/bot/works/${idZhDraft}`,
      headers: { ...botHeaders, 'If-Match': '1', 'Idempotency-Key': 'fpw_a04_bot_patch' },
      body: { status: 'ready' },
    });
    assert.equal(rBotPatch.status, 400);
    assert.equal(rBotPatch.json.error.code, 'SOURCE_ONLY_PLATFORM');

    const rLive = await httpRequest({
      port,
      method: 'POST',
      path: `/api/works/${idZhDraft}/record-live`,
      headers: { ...uiHeaders, 'If-Match': '1', 'Idempotency-Key': 'fpw_a04_live' },
      body: { url: 'https://zhuanlan.zhihu.com/p/123456' },
    });
    assert.equal(rLive.status, 400);
    assert.equal(rLive.json.error.code, 'SOURCE_ONLY_PLATFORM');

    const zhRowAfter = db.prepare('SELECT status, version FROM works WHERE id = ?').get(idZhDraft);
    assert.equal(zhRowAfter.status, 'drafting');
    assert.equal(zhRowAfter.version, 1);

    const rDy = await httpRequest({
      port,
      method: 'PATCH',
      path: `/api/works/${idDyDraft}`,
      headers: { ...uiHeaders, 'If-Match': '1' },
      body: { status: 'ready' },
    });
    assert.equal(rDy.status, 200);
    assert.equal(rDy.json.work.status, 'ready');

    const qRes = await httpRequest({ port, path: '/api/works/production-queue?undispatched=1', headers: botHeaders });
    assert.equal(qRes.status, 200);
    assert.deepEqual(qRes.json.items.map((x) => x.id), [idDyIdea]);

    const dispBad = await httpRequest({
      port,
      method: 'POST',
      path: `/api/works/${idZhIdea}/dispatch`,
      headers: botHeaders,
      body: { to: '🎯知乎增长' },
    });
    assert.equal(dispBad.status, 400);
    assert.equal(dispBad.json.error.code, 'SOURCE_ONLY_PLATFORM');

    const cliDisp = spawnSync(
      process.execPath,
      [WB_BIN, 'works', 'dispatch', idZhIdea, '--to', '🎯知乎增长'],
      {
        cwd: WB_ROOT,
        encoding: 'utf8',
        env: { ...process.env, WB_HOME: env.tmpDir, WORKBENCH_DB_PATH: env.cfg.db_path, WB_USER_DIR: env.userDir },
      }
    );
    assert.equal(cliDisp.status, 1);
    assert.ok((cliDisp.stderr + cliDisp.stdout).includes('SOURCE_ONLY_PLATFORM'));

    const archOk = await httpRequest({
      port,
      method: 'POST',
      path: `/api/works/${idZhDraft}/review-archive`,
      headers: uiHeaders,
      body: { archived: true, note: '知乎仅作选题来源，归档历史草稿' },
    });
    assert.equal(archOk.status, 200);

    const cancelOk = await httpRequest({
      port,
      method: 'POST',
      path: `/api/works/${idZhIdea}/cancel-idea`,
      headers: uiHeaders,
      body: { reason: '清理知乎历史选题' },
    });
    assert.equal(cancelOk.status, 200);
  } finally {
    await env.cleanup();
    await kb.close();
  }
});

test('FPW-A07 – FPW-A11: 公众号 5 大组 12 条 WECHAT_* 确定性规则全量正负例覆盖', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fpw-wechat-'));
  try {
    const coverHead = path.join(dir, 'cover-900x383.png');
    const coverSub = path.join(dir, 'cover-500x500.png');
    const coverTiny = path.join(dir, 'cover-450x191.png');
    const img1 = path.join(dir, 'fig1.png');
    const img2 = path.join(dir, 'fig2.png');
    fs.writeFileSync(coverHead, makePngBuffer(900, 383));
    fs.writeFileSync(coverSub, makePngBuffer(500, 500));
    fs.writeFileSync(coverTiny, makePngBuffer(450, 191));
    fs.writeFileSync(img1, makePngBuffer(800, 450));
    fs.writeFileSync(img2, makePngBuffer(800, 450));

    assert.equal(probeImageDimensions(coverHead).width, 900);
    assert.equal(probeImageDimensions(coverSub).height, 500);

    const goodHtmlPath = path.join(dir, 'good.html');
    const goodMdPath = path.join(dir, 'good.md');
    fs.writeFileSync(goodHtmlPath, makeGoodHtml({ withPlaceholders: 2 }));
    fs.writeFileSync(goodMdPath, makeGoodMd());

    const okRes = checkWechatArticle({
      htmlPath: goodHtmlPath,
      coverPath: coverHead,
      slot: 'headline',
      title: '用确定性脚本卡住公众号草稿上线质量',
      digest: '一套纯本地零依赖预检工具，发布前拦截格式与素材错误。',
      sourceMdPath: goodMdPath,
      images: [img1, img2],
      stage: 'pre-push',
    });
    assert.equal(okRes.ok, true, JSON.stringify(okRes.failures));

    for (const badFrag of [
      '<p style="font-size:15px;">同步发布在知乎专栏，欢迎阅读。</p>',
      '<p style="font-size:15px;"><span data-src="https://zhuanlan.zhihu.com/p/1">测试链接属性。</span></p>',
      '<p style="font-size:15px;">谢邀，人在现场刚下飞机。</p>',
      '<p style="font-size:15px;">题主问的这个问题非常关键。</p>',
      '<p style="font-size:15px;">觉得有帮助请点个赞同支持一下。</p>',
    ]) {
      const p = path.join(dir, 'zh.html');
      fs.writeFileSync(p, makeGoodHtml({ extraBody: badFrag }));
      const r = checkWechatArticle({ htmlPath: p, coverPath: coverHead, title: '干净标题' });
      assert.ok(r.failures.some((f) => f.code === 'WECHAT_DE_ZHIHU'), badFrag);
    }

    assert.ok(checkWechatArticle({ htmlPath: goodHtmlPath, coverPath: coverSub, slot: 'headline', title: '正常标题', images: [img1, img2] }).failures.some((f) => f.code === 'WECHAT_COVER_SPEC'));
    assert.ok(checkWechatArticle({ htmlPath: goodHtmlPath, coverPath: coverTiny, slot: 'headline', title: '正常标题', images: [img1, img2] }).failures.some((f) => f.code === 'WECHAT_COVER_SPEC'));
    assert.equal(
      checkWechatMulti([
        { html: goodHtmlPath, cover: coverHead, title: '头条文章', images: [img1, img2] },
        { html: goodHtmlPath, cover: coverSub, title: '次条文章', images: [img1, img2] },
      ]).ok,
      true
    );
    assert.equal(
      checkWechatMulti([
        { html: goodHtmlPath, cover: coverSub, title: '头条错传', images: [img1, img2] },
        { html: goodHtmlPath, cover: coverHead, title: '次条错传', images: [img1, img2] },
      ]).ok,
      false
    );
    assert.ok(
      checkWechatArticle({ htmlPath: goodHtmlPath, coverPath: coverHead, title: '超长'.repeat(40), digest: '摘要'.repeat(70), images: [img1, img2] }).failures.filter(
        (f) => f.code === 'WECHAT_TITLE_DIGEST'
      ).length >= 2
    );

    for (const [code, frag] of [
      ['WECHAT_HTML_UNSAFE', '<script>alert(1)</script><p style="font-size:15px;" onclick="x()">危险内容。</p>'],
      ['WECHAT_HTML_INLINE_STYLE', '<style>p{color:red}</style><p>没有行内样式的正文段落。</p>'],
      ['WECHAT_DOUBLE_H1', '<h1 style="font-size:22px;">正文双标题</h1>'],
      ['WECHAT_MD_RESIDUAL', '<p style="font-size:15px;">### 残留小节和 **加粗** 语法。</p>'],
    ]) {
      const p = path.join(dir, `${code}.html`);
      fs.writeFileSync(p, makeGoodHtml({ extraBody: frag }));
      const r = checkWechatArticle({ htmlPath: p, coverPath: coverHead, title: '正常标题' });
      assert.ok(r.failures.some((f) => f.code === code), code);
    }

    const hugeParaHtml = path.join(dir, 'huge.html');
    fs.writeFileSync(hugeParaHtml, makeGoodHtml({ extraBody: `<p style="font-size:15px;">${'这是一个特别长的手机端段落测试内容'.repeat(20)}。</p>` }));
    assert.ok(checkWechatArticle({ htmlPath: hugeParaHtml, coverPath: coverHead, title: '正常标题' }).failures.some((f) => f.code === 'WECHAT_MOBILE_SHORT_PARA'));

    const noPunctHtml = path.join(dir, 'nopunct.html');
    fs.writeFileSync(
      noPunctHtml,
      makeGoodHtml({
        extraBody:
          '<p style="font-size:15px;">第一段很长但是完全没有句末标点符号在这里结束</p>' +
          '<p style="font-size:15px;">第二段也很长同样完全没有句末标点符号在这里结束</p>',
      })
    );
    assert.ok(checkWechatArticle({ htmlPath: noPunctHtml, coverPath: coverHead, title: '正常标题' }).failures.some((f) => f.code === 'WECHAT_PARA_PUNCTUATION'));

    const eatenQuestionHtml = path.join(dir, 'eaten.html');
    fs.writeFileSync(eatenQuestionHtml, makeGoodHtml().replace('是不是稳妥很多？', '是不是稳妥很多。'));
    assert.ok(
      checkWechatArticle({ htmlPath: eatenQuestionHtml, coverPath: coverHead, title: '正常标题', sourceMdPath: goodMdPath }).failures.some(
        (f) => f.code === 'WECHAT_PARA_PUNCTUATION'
      )
    );

    assert.ok(checkWechatArticle({ htmlPath: goodHtmlPath, coverPath: coverHead, title: '正常标题', images: [img1], stage: 'pre-push' }).failures.some((f) => f.code === 'WECHAT_IMAGE_INTEGRITY'));
    assert.ok(checkWechatArticle({ htmlPath: goodHtmlPath, coverPath: coverHead, title: '正常标题', stage: 'final-html' }).failures.some((f) => f.code === 'WECHAT_IMAGE_INTEGRITY'));

    const emptyImgHtml = path.join(dir, 'emptyimg.html');
    fs.writeFileSync(emptyImgHtml, makeGoodHtml({ extraBody: '<p style="margin:8px 0;"><img src="" /></p>' }));
    assert.ok(checkWechatArticle({ htmlPath: emptyImgHtml, coverPath: coverHead, title: '正常标题' }).failures.some((f) => f.code === 'WECHAT_IMAGE_INTEGRITY'));

    const extLinkHtml = path.join(dir, 'extlink.html');
    fs.writeFileSync(extLinkHtml, makeGoodHtml({ extraBody: '<p style="font-size:15px;"><a href="https://example.com">外部链接</a>。</p>' }));
    assert.ok(checkWechatArticle({ htmlPath: extLinkHtml, coverPath: coverHead, title: '正常标题' }).failures.some((f) => f.code === 'WECHAT_NO_EXT_LINK'));

    const induceHtml = path.join(dir, 'induce.html');
    fs.writeFileSync(induceHtml, makeGoodHtml({ extraBody: '<p style="font-size:15px;">转发朋友圈免费领，全网第一教程加微领取！</p>' }));
    assert.ok(checkWechatArticle({ htmlPath: induceHtml, coverPath: coverHead, title: '正常标题' }).failures.some((f) => f.code === 'WECHAT_INDUCE_AND_LIMITS'));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('FPW-A12: 来源登记 6 类 SRC_* 校验（含 markdown_sha256 双向硬判）与 prefillCheck 联锁', async () => {
  const env = await createTestEnv();
  try {
    const htmlText = makeGoodHtml();
    const mdText = makeGoodMd();
    const htmlBytes = Buffer.from(htmlText, 'utf8');
    const mdBytes = Buffer.from(mdText, 'utf8');

    assert.ok(
      validateSourceRegistry({ ...makeSourceRecord({ htmlText, mdText }), extra_evil: true }, { htmlBytes, mdBytes }).failures.some(
        (f) => f.code === 'SRC_SCHEMA_INVALID'
      )
    );
    assert.ok(
      validateSourceRegistry(makeSourceRecord({ htmlText, mdText }), { htmlBytes: Buffer.from(`${htmlText} `, 'utf8'), mdBytes }).failures.some(
        (f) => f.code === 'SRC_HASH_MISMATCH'
      )
    );
    assert.ok(
      validateSourceRegistry(makeSourceRecord({ htmlText, mdText }), { htmlBytes, mdBytes: Buffer.from(`${mdText}！`, 'utf8') }).failures.some(
        (f) => f.code === 'SRC_HASH_MISMATCH'
      )
    );
    assert.ok(
      validateSourceRegistry(makeSourceRecord({ htmlText, mdText }), { htmlBytes, mdBytes: null }).failures.some(
        (f) => f.code === 'SRC_HASH_MISMATCH'
      )
    );
    assert.equal(validateSourceRegistry(makeSourceRecord({ htmlText, mdText: null }), { htmlBytes, mdBytes: null }).ok, true);

    assert.ok(
      validateSourceRegistry(
        makeSourceRecord({
          htmlText,
          mdText,
          overrides: { sources: [{ source_type: 'kb_doc', title: '内部文档', captured_at: '2026-12-25', sensitivity: 'internal', verified_facts: [] }] },
        }),
        { htmlBytes, mdBytes }
      ).failures.some((f) => f.code === 'SRC_SENSITIVITY_BLOCKED')
    );

    assert.ok(
      validateSourceRegistry(
        makeSourceRecord({
          htmlText,
          mdText,
          overrides: { creation_mode: 'internal_mother_rewritten', origin_mother: { kind: 'kb_note', ref_id: 'note_1', de_platformed_confirmed: false } },
        }),
        { htmlBytes, mdBytes }
      ).failures.some((f) => f.code === 'SRC_MOTHER_DEPLATFORM_REQUIRED')
    );

    const needHtml = makeGoodHtml({ extraBody: '<p style="font-size:15px;">待核实数据 [NEED: verified 2026营收]。</p>' });
    assert.ok(
      validateSourceRegistry(makeSourceRecord({ htmlText: needHtml, mdText }), { htmlBytes: Buffer.from(needHtml, 'utf8'), mdBytes }).failures.some(
        (f) => f.code === 'SRC_FACT_OR_PRIVACY_VIOLATION'
      )
    );

    assert.ok(
      validateSourceRegistry(
        makeSourceRecord({
          htmlText,
          mdText,
          overrides: { sources: [{ source_type: 'kb_doc', title: '泄露测试 wba_1234567890abcdef', captured_at: '2026-12-25', sensitivity: 'public', verified_facts: [] }] },
        }),
        { htmlBytes, mdBytes }
      ).failures.some((f) => f.code === 'SRC_PRIVACY_LEAK')
    );

    const { db, cfg } = env.app.ctx;
    fs.mkdirSync(cfg.asset_root, { recursive: true });
    const copyRel = 'mp-article.md';
    const htmlRel = 'mp-article.html';
    const coverRel = 'mp-cover.png';
    fs.writeFileSync(path.join(cfg.asset_root, copyRel), mdText, 'utf8');
    fs.writeFileSync(path.join(cfg.asset_root, htmlRel), htmlText, 'utf8');
    fs.writeFileSync(path.join(cfg.asset_root, coverRel), makePngBuffer(900, 383));
    const now = Date.now();
    db.prepare(
      `INSERT INTO works(id, ext_key, platform, line, title, status, plan_date, copy_path, cover_path, assets_json, compliance_level, version, created_by, created_at, updated_at)
       VALUES ('wk_mp_src', 'ext:mp_src', 'wechat_mp', 'B', '公众号标准测试标题', 'ready', ?, ?, ?, ?, 'green', 1, 'admin', ?, ?)`
    ).run(todayShanghai(), copyRel, coverRel, JSON.stringify([htmlRel]), now, now);

    const cliReview = spawnSync(
      process.execPath,
      [WB_BIN, 'works', 'risk-review', 'wk_mp_src', '--state', 'pass', '--note', '已核对语境', '--confirm-warnings'],
      {
        cwd: WB_ROOT,
        encoding: 'utf8',
        env: { ...process.env, WB_HOME: env.tmpDir, WORKBENCH_DB_PATH: cfg.db_path, WB_USER_DIR: env.userDir },
      }
    );
    assert.equal(cliReview.status, 0, cliReview.stderr);

    const beforeReg = await prefillCheck(env.app.ctx, 'wk_mp_src');
    assert.equal(beforeReg.draft_allowed, false);
    assert.ok((beforeReg.reasons || []).some((r) => r.includes('来源登记')));

    const reg = registerWorkSource(
      db,
      'wk_mp_src',
      makeSourceRecord({ htmlText, mdText, title: '公众号标准测试标题' }),
      { htmlBytes, mdBytes, expectedTitle: '公众号标准测试标题', expectedSlot: 'headline' }
    );
    assert.equal(reg.ok, true);
    const afterReg = await prefillCheck(env.app.ctx, 'wk_mp_src');
    assert.equal(afterReg.draft_allowed, true, JSON.stringify(afterReg.reasons));

    fs.writeFileSync(path.join(cfg.asset_root, copyRel), `${mdText}改`, 'utf8');
    const afterMdTamper = await prefillCheck(env.app.ctx, 'wk_mp_src');
    assert.equal(afterMdTamper.draft_allowed, false);
    assert.ok((afterMdTamper.reasons || []).some((r) => r.includes('SRC_HASH_MISMATCH') || r.includes('哈希')));
  } finally {
    await env.cleanup();
  }
});

test('FPW-A15 & FPW-A16: CRLF/LF 规范化哈希与中文带空格目录一致 + UI/规则标签 100% 中文无英文裸露', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fpw 中文 空格 '));
  try {
    const lfHtml = makeGoodHtml();
    const crlfHtml = `\uFEFF${lfHtml.replace(/\n/g, '\r\n')}`;
    const lfMd = makeGoodMd();
    const crlfMd = `\uFEFF${lfMd.replace(/\n/g, '\r\n')}`;
    assert.equal(canonicalTextSha256(lfHtml), canonicalTextSha256(crlfHtml));
    assert.equal(canonicalTextSha256(lfMd), canonicalTextSha256(crlfMd));

    const coverPath = path.join(dir, '头条 封面.png');
    const htmlPath = path.join(dir, '文章 正文.html');
    const mdPath = path.join(dir, '母稿 原文.md');
    const srcPath = path.join(dir, '来源 登记.sources.json');
    fs.writeFileSync(coverPath, makePngBuffer(900, 383));
    fs.writeFileSync(htmlPath, crlfHtml, 'utf8');
    fs.writeFileSync(mdPath, crlfMd, 'utf8');
    fs.writeFileSync(srcPath, JSON.stringify(makeSourceRecord({ htmlText: lfHtml, mdText: lfMd, title: '中文空格路径测试' })));

    const pre = spawnSync(
      process.execPath,
      [WB_BIN, 'wechat', 'preflight', '--html', htmlPath, '--cover', coverPath, '--sources', srcPath, '--source-md', mdPath, '--title', '中文空格路径测试', '--json'],
      { cwd: WB_ROOT, encoding: 'utf8' }
    );
    assert.equal(pre.status, 0, pre.stderr || pre.stdout);
    assert.equal(JSON.parse(pre.stdout).ok, true);

    const labels = loadLabels();
    assert.ok(ERROR_CODES_ZH.SOURCE_ONLY_PLATFORM?.text && /[\u4e00-\u9fff]/.test(ERROR_CODES_ZH.SOURCE_ONLY_PLATFORM.text));
    for (const code of [
      'WECHAT_DE_ZHIHU', 'WECHAT_COVER_SPEC', 'WECHAT_TITLE_DIGEST', 'WECHAT_HTML_UNSAFE',
      'WECHAT_HTML_INLINE_STYLE', 'WECHAT_DOUBLE_H1', 'WECHAT_MD_RESIDUAL',
      'WECHAT_MOBILE_SHORT_PARA', 'WECHAT_PARA_PUNCTUATION', 'WECHAT_IMAGE_INTEGRITY',
      'WECHAT_NO_EXT_LINK', 'WECHAT_INDUCE_AND_LIMITS',
      'SRC_SCHEMA_INVALID', 'SRC_HASH_MISMATCH', 'SRC_MOTHER_DEPLATFORM_REQUIRED',
      'SRC_SENSITIVITY_BLOCKED', 'SRC_FACT_OR_PRIVACY_VIOLATION', 'SRC_PRIVACY_LEAK',
    ]) {
      assert.ok(RULE_LABELS[code] && /[\u4e00-\u9fff]/.test(RULE_LABELS[code]), code);
      assert.ok(labels.rules?.[code] && /[\u4e00-\u9fff]/.test(labels.rules[code]), code);
    }
    for (const st of ['registered', 'pending', 'source_only', 'headline', 'sub']) {
      assert.ok(SOURCE_REGISTRY_STATE_LABELS[st] && /[\u4e00-\u9fff]/.test(SOURCE_REGISTRY_STATE_LABELS[st]), st);
      assert.ok(labels.sourceRegistryStatus?.[st] && /[\u4e00-\u9fff]/.test(labels.sourceRegistryStatus[st]), st);
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('W2034 对抗回归（P0-1 / P1-5 / P1-6 / P1-7 / P2-3）：存量知乎 upsert 换平台拦截、十六进制实体/Cf/无引号外链/非 <p> 占位符与空正文底线', async (t) => {
  const env = await createTestEnv();
  t.after(() => env.cleanup());
  const { port, app, keys } = env;
  const db = app.ctx.db;
  const now = Date.now();
  const zhId = '01ZZZZZZZZZZZZZZZZZZZZZZ01';
  db.prepare(
    `INSERT INTO works (id, ext_key, platform, line, title, status, plan_date, version, created_by, created_at, updated_at)
     VALUES (?, ?, 'zhihu_article', 'B', '历史知乎稿', 'drafting', '2026-12-26', 1, 'shiyi', ?, ?)`
  ).run(zhId, 'ext:audit_zh_p01', now, now);

  const botHeaders = (idem) => ({
    Authorization: `Bearer ${keys.botKey}`,
    'X-Bot-Name': 'shiyi',
    'Idempotency-Key': idem,
  });

  const rSwitch = await httpRequest({
    port,
    path: '/api/bot/works',
    method: 'POST',
    headers: botHeaders('w2034-p01-switch-platform'),
    body: {
      ext_key: 'ext:audit_zh_p01',
      platform: 'douyin',
      line: 'B',
      title: '洗白后的历史稿',
      status: 'published',
    },
  });
  assert.equal(rSwitch.status, 400);
  assert.equal(rSwitch.json.error?.code, 'SOURCE_ONLY_PLATFORM');
  assert.deepEqual(
    { ...db.prepare('SELECT platform, status, version, title FROM works WHERE id = ?').get(zhId) },
    { platform: 'zhihu_article', status: 'drafting', version: 1, title: '历史知乎稿' }
  );

  const rSame = await httpRequest({
    port,
    path: '/api/bot/works',
    method: 'POST',
    headers: botHeaders('w2034-p01-same-platform'),
    body: {
      ext_key: 'ext:audit_zh_p01',
      platform: 'zhihu_article',
      line: 'B',
      title: '历史知乎稿',
      status: 'ready',
    },
  });
  assert.equal(rSame.status, 400);
  assert.equal(rSame.json.error?.code, 'SOURCE_ONLY_PLATFORM');

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'w2034-wb-wx-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const coverHead = path.join(dir, 'head.png');
  const img1 = path.join(dir, '01-demo.png');
  fs.writeFileSync(coverHead, makePngBuffer(900, 383));
  fs.writeFileSync(img1, makePngBuffer(800, 600));

  const hexZhPath = path.join(dir, 'hex-zhihu.html');
  fs.writeFileSync(hexZhPath, makeGoodHtml({ extraBody: '<p style="font-size:15px;">&#x8c22;&#x9080;，先看结论。</p>' }), 'utf8');
  assert.ok(checkWechatArticle({ htmlPath: hexZhPath, coverPath: coverHead, title: '安全标题' }).failures.some((f) => f.code === 'WECHAT_DE_ZHIHU'));

  const cfZhPath = path.join(dir, 'cf-zhihu.html');
  fs.writeFileSync(cfZhPath, makeGoodHtml({ extraBody: '<p style="font-size:15px;">谢\u2060邀，先看结论。</p>' }), 'utf8');
  assert.ok(checkWechatArticle({ htmlPath: cfZhPath, coverPath: coverHead, title: '安全标题' }).failures.some((f) => f.code === 'WECHAT_DE_ZHIHU'));

  const shyZhPath = path.join(dir, 'shy-zhihu.html');
  fs.writeFileSync(shyZhPath, makeGoodHtml({ extraBody: '<p style="font-size:15px;">谢&shy;邀，先看结论。</p>' }), 'utf8');
  assert.ok(checkWechatArticle({ htmlPath: shyZhPath, coverPath: coverHead, title: '安全标题' }).failures.some((f) => f.code === 'WECHAT_DE_ZHIHU'));

  const badEntPath = path.join(dir, 'bad-entity.html');
  fs.writeFileSync(badEntPath, makeGoodHtml({ extraBody: '<p style="font-size:15px;">测试异常实体 &#999999999; 与 &#x110000; 不崩溃。</p>' }), 'utf8');
  assert.ok(checkWechatArticle({ htmlPath: badEntPath, coverPath: coverHead, title: '安全标题' }).failures.some((f) => f.code === 'WECHAT_HTML_UNSAFE'));

  const unquotedHrefPath = path.join(dir, 'unquoted-href.html');
  fs.writeFileSync(unquotedHrefPath, makeGoodHtml({ extraBody: '<p style="font-size:15px;"><a href=https://evil.example/x>点这里</a>。</p>' }), 'utf8');
  assert.ok(checkWechatArticle({ htmlPath: unquotedHrefPath, coverPath: coverHead, title: '安全标题' }).failures.some((f) => f.code === 'WECHAT_NO_EXT_LINK'));

  const emptyPath = path.join(dir, 'empty.html');
  fs.writeFileSync(emptyPath, '   \n\t  ', 'utf8');
  const rEmpty = checkWechatArticle({ htmlPath: emptyPath, coverPath: coverHead, title: '安全标题' });
  assert.equal(rEmpty.ok, false);
  assert.ok(rEmpty.failures.some((f) => f.code === 'WECHAT_HTML_UNSAFE'));

  const divPhPath = path.join(dir, 'div-placeholder.html');
  fs.writeFileSync(divPhPath, makeGoodHtml({ extraBody: '<div style="margin:8px 0;">[图片1：测试图]</div>' }), 'utf8');
  const rDivPh = checkWechatArticle({ htmlPath: divPhPath, coverPath: coverHead, imagesDir: dir, title: '安全标题' });
  assert.equal(rDivPh.ok, false);
  assert.ok(rDivPh.failures.some((f) => f.code === 'WECHAT_IMAGE_INTEGRITY'));
});

test('W2036：具名格式符与空白不能拆开公众号禁用词，正常排版与转义字面量保留', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'w2036-wx-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const coverPath = path.join(dir, 'head.png');
  fs.writeFileSync(coverPath, makePngBuffer(900, 383));
  const check = (body) => checkWechatArticle({
    html: makeGoodHtml({ extraBody: `<p style="font-size:15px;">${body}。</p>` }),
    coverPath, title: '排版示例',
  });
  const names = [
    'zwnj', 'zwj', 'lrm', 'rlm', 'Tab', 'NewLine', 'numsp', 'shy', 'ZeroWidthSpace',
    'NegativeVeryThinSpace', 'NegativeThinSpace', 'NegativeMediumSpace', 'NegativeThickSpace',
    'NoBreak', 'InvisibleTimes', 'InvisibleComma', 'ApplyFunction', 'it', 'ic', 'af',
    'nbsp', 'NonBreakingSpace', 'ensp', 'emsp', 'emsp13', 'emsp14', 'thinsp', 'puncsp',
    'hairsp', 'VeryThinSpace', 'ThinSpace', 'MediumSpace', 'ThickSpace',
  ];
  const gaps = new Set(names.flatMap((name) => [`&${name};`, `&${name.toLowerCase()};`]));
  for (const gap of [...gaps, '&nbsp', '&shy', '&#9;', '&#x2007;', ' &rlm;&Tab; ']) {
    const result = check(`知${gap}乎，免${gap}费领`);
    for (const code of ['WECHAT_DE_ZHIHU', 'WECHAT_INDUCE_AND_LIMITS']) {
      assert.ok(result.failures.some((f) => f.code === code), `${gap} 应命中 ${code}`);
    }
  }
  for (const body of ['示例&emsp;说明&copy;，甲&Tab;乙', '知&amp;zwnj;乎', '知&copy;乎']) {
    const result = check(body);
    assert.equal(result.ok, true, JSON.stringify(result.failures));
  }
});

test('W2038：标题、摘要和正文共享一次解码，词典与内置红线一致，保留卡片原始计数', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'w2038-wx-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const coverPath = path.join(dir, 'head.png');
  fs.writeFileSync(coverPath, makePngBuffer(900, 383));
  const check = (field, text, options = {}) => checkWechatArticle({
    coverPath, title: '日常笔记', html: '<p style="font-size:16px;">正常正文。</p>',
    ...options, [field]: field === 'html' ? `<p style="font-size:16px;">${text}。</p>` : text,
  });
  for (const field of ['title', 'digest', 'html']) {
    const expectFailure = (value, code, options) => {
      const result = check(field, value, options);
      assert.equal(result.ok, false, `${field} / ${value}`);
      assert.ok(result.failures.some((f) => f.code === code), `${field} / ${value} / ${code}`);
    };
    for (const value of ['加&zwnj;微', '免&#x8D39;领', '免&#36153;领', '全网第&zwnj;一', '100&numsp;%']) {
      expectFailure(value, 'WECHAT_INDUCE_AND_LIMITS');
    }
    for (const gap of ['&zwnj;', '&DotDot;', '&DownBreve;', '&TripleDot;', '&tdot;', '&#x20dc;', '&Tab; &#8203;']) {
      expectFailure(`知${gap}乎`, 'WECHAT_DE_ZHIHU');
      expectFailure(`加${gap}微`, 'WECHAT_INDUCE_AND_LIMITS');
      expectFailure(`特${gap}定词`, 'WECHAT_INDUCE_AND_LIMITS', { lexicon: { induce_words: ['特定词'] } });
    }
    expectFailure('数字&#x110000;', 'WECHAT_HTML_UNSAFE');
    for (const value of ['日常笔记', '甲&emsp;乙', '知&amp;zwnj;乎', '免&amp;#x8D39;领', '加&copy;微']) {
      const result = check(field, value);
      assert.ok(result.ok, JSON.stringify(result.failures));
      if (field === 'title') assert.equal(result.title, value);
      if (field !== 'html') assert.equal(result.stats[field + '_chars'], [...value].length);
    }
  }
  assert.ok(check('title', '参加', { digest: '微风轻拂' }).ok);
});
