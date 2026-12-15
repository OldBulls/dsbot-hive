import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createTestEnv, httpRequest, loginRole } from './helpers.mjs';
import { importLedger } from '../src/importers/ledger.mjs';
import { importChapters } from '../src/importers/chapters.mjs';
import { checkPriceRedline, lintSuggestedReply, runComplianceCheck } from '../src/rules/engine.mjs';
import { scanMp4Faststart } from '../src/lib/media-probe.mjs';
import { RULE_LABELS } from '../src/lib/zh-codes.mjs';

test('M3-G2 HTTP Range on real MP4s + WeChat sandbox preview CSP', async () => {
  const env = await createTestEnv();
  try {
    const { port, keys, app, cfg, tmpDir } = env;
    const hasRealLedger = Boolean(cfg.sources?.ledger && fs.existsSync(cfg.sources.ledger));
    if (hasRealLedger) {
      importLedger(app.ctx.db, cfg);
      importChapters(app.ctx.db, cfg);
    } else {
      // 公开母版无作者桌面真实台账/MP4 时，用自建合成 MP4 与公众号 HTML 覆盖完整 Range 与 CSP 契约
      const vidRel = '视频成片/range-sample.mp4';
      const wxRel = '文案稿/csp-sample.html';
      const vidAbs = path.join(cfg.asset_root, vidRel);
      const wxAbs = path.join(cfg.asset_root, wxRel);
      fs.mkdirSync(path.dirname(vidAbs), { recursive: true });
      fs.mkdirSync(path.dirname(wxAbs), { recursive: true });
      const buf = Buffer.alloc(4096, 0x41);
      buf.writeUInt32BE(16, 0);
      buf.write('ftyp', 4, 'ascii');
      buf.writeUInt32BE(16, 16);
      buf.write('moov', 20, 'ascii');
      buf.writeUInt32BE(4064, 32);
      buf.write('mdat', 36, 'ascii');
      fs.writeFileSync(vidAbs, buf);
      fs.writeFileSync(wxAbs, '<html><body><p>测试预览</p></body></html>', 'utf8');
      const now = Date.now();
      app.ctx.db
        .prepare(
          `INSERT INTO works(id, ext_key, platform, line, title, status, plan_date, video_path, version, created_by, created_at, updated_at)
           VALUES ('wk_range_syn_1', 'ext:range_syn_1', 'douyin', 'B', 'Range 合成测试视频', 'ready', '2026-12-14', ?, 1, 'test', ?, ?)`
        )
        .run(vidRel, now, now);
      app.ctx.db
        .prepare(
          `INSERT INTO works(id, ext_key, platform, line, title, status, plan_date, wechat_html_path, version, created_by, created_at, updated_at)
           VALUES ('wk_wx_syn_1', 'ext:wx_syn_1', 'wechat_mp', 'B', 'CSP 合成测试公众号', 'ready', '2026-12-14', ?, 1, 'test', ?, ?)`
        )
        .run(wxRel, now, now);
    }
    const admin = await loginRole(port, keys.adminKey);

    // Find a real MP4 from imported works
    const videoWork = app.ctx.db.prepare('SELECT * FROM works WHERE video_path IS NOT NULL LIMIT 1').get();
    assert.ok(videoWork, 'Expected at least 1 real video work from ledger');

    const encodedPath = videoWork.video_path
      .split('/')
      .map((s) => encodeURIComponent(s))
      .join('/');

    // 200 full or 206 partial
    const r206 = await httpRequest({
      port,
      path: `/api/assets/${encodedPath}`,
      headers: { Cookie: admin.cookie, Range: 'bytes=0-1023' },
    });
    assert.equal(r206.status, 206);
    assert.equal(r206.buf.length, 1024);
    assert.match(r206.headers['content-range'], /^bytes 0-1023\/\d+$/);
    assert.equal(r206.headers['accept-ranges'], 'bytes');

    // Out of bounds -> 416
    const r416 = await httpRequest({
      port,
      path: `/api/assets/${encodedPath}`,
      headers: { Cookie: admin.cookie, Range: 'bytes=999999999-' },
    });
    assert.equal(r416.status, 416);
    assert.match(r416.headers['content-range'], /^bytes \*\/\d+$/);

    // Multi-range -> ignored per RFC 7233, returns 200 full
    const rMulti = await httpRequest({
      port,
      path: `/api/assets/${encodedPath}`,
      headers: { Cookie: admin.cookie, Range: 'bytes=0-10, 20-30' },
    });
    assert.equal(rMulti.status, 200);

    // WeChat HTML preview CSP
    const wxWork = app.ctx.db.prepare("SELECT * FROM works WHERE wechat_html_path IS NOT NULL LIMIT 1").get();
    if (wxWork) {
      const prev = await httpRequest({
        port,
        path: `/api/preview/wechat/${encodeURIComponent(wxWork.id)}`,
        headers: { Cookie: admin.cookie },
      });
      assert.equal(prev.status, 200);
      assert.ok(prev.headers['content-type'].includes('text/html'));
      assert.ok(prev.headers['content-security-policy'].includes("sandbox; default-src 'none'"));
    }
  } finally {
    await env.cleanup();
  }
});

test('M3-G2 compliance rules: P1-1 WeChat mmbiz.qpic.cn, P2-1 missing moov, P2-2 PRICE_REDLINE, XHS/BILI/CHAPTERS', async () => {
  const env = await createTestEnv();
  try {
    const { cfg, tmpDir } = env;
    const mockAssetRoot = path.join(tmpDir, 'mock_assets');
    fs.mkdirSync(path.join(mockAssetRoot, '文案稿'), { recursive: true });
    fs.mkdirSync(path.join(mockAssetRoot, '视频成片'), { recursive: true });
    const testCfg = { ...cfg, asset_root: mockAssetRoot };

    // P1-1: WeChat HTML with mmbiz.qpic.cn image src MUST NOT trigger CONTACT_REDLINE
    const wxHtmlRel = '文案稿/wx-ok.html';
    fs.writeFileSync(
      path.join(mockAssetRoot, wxHtmlRel),
      '<html><body><p>这是正常技术分享文章</p><img src="https://mmbiz.qpic.cn/mmbiz_png/abc/0" /></body></html>'
    );
    const wxReport = await runComplianceCheck(
      {
        platform: 'wechat_mp',
        title: '教程被盗卖怎么防？用物理隔离思路彻底解决',
        wechat_html_path: wxHtmlRel,
      },
      testCfg
    );
    const contactRule = wxReport.result.checklist.find((r) => r.item === 'CONTACT_REDLINE');
    assert.equal(contactRule.status, 'pass');
    const imgRule = wxReport.result.checklist.find((r) => r.item === 'WECHAT_IMG_PLACEHOLDER');
    assert.equal(imgRule.status, 'pass');

    // Placeholder img src triggers WECHAT_IMG_PLACEHOLDER warn
    const wxBadRel = '文案稿/wx-bad.html';
    fs.writeFileSync(
      path.join(mockAssetRoot, wxBadRel),
      '<html><body><p>正文</p><img src="占位图_1.png" /></body></html>'
    );
    const wxBadReport = await runComplianceCheck(
      { platform: 'wechat_mp', title: '测试公众号文章', wechat_html_path: wxBadRel },
      testCfg
    );
    assert.equal(wxBadReport.result.checklist.find((r) => r.item === 'WECHAT_IMG_PLACEHOLDER').status, 'warn');

    // P2-1: Missing moov MP4 fails VIDEO_FASTSTART; moov after mdat fails
    const noMoovPath = path.join(mockAssetRoot, '视频成片/no-moov.mp4');
    const ftypBox = Buffer.alloc(16);
    ftypBox.writeUInt32BE(16, 0);
    ftypBox.write('ftyp', 4, 'ascii');
    const mdatBox = Buffer.alloc(16);
    mdatBox.writeUInt32BE(16, 0);
    mdatBox.write('mdat', 4, 'ascii');
    fs.writeFileSync(noMoovPath, Buffer.concat([ftypBox, mdatBox]));
    const scanNoMoov = scanMp4Faststart(noMoovPath);
    assert.equal(scanNoMoov.moovOffset, null);

    const noMoovRep = await runComplianceCheck(
      { platform: 'douyin', title: '测试缺moov', video_path: '视频成片/no-moov.mp4' },
      testCfg,
      { probeVideoFn: async () => ({ width: 1080, height: 1920, duration: 60, codec: 'h264', audio_codec: 'aac' }) }
    );
    assert.equal(noMoovRep.result.checklist.find((r) => r.item === 'VIDEO_FASTSTART').status, 'fail');

    const lateMoovPath = path.join(mockAssetRoot, '视频成片/late-moov.mp4');
    const moovBox = Buffer.alloc(16);
    moovBox.writeUInt32BE(16, 0);
    moovBox.write('moov', 4, 'ascii');
    fs.writeFileSync(lateMoovPath, Buffer.concat([ftypBox, mdatBox, moovBox]));
    const lateScan = scanMp4Faststart(lateMoovPath);
    assert.ok(lateScan.moovOffset > lateScan.mdatOffset);

    // P2-2: PRICE_REDLINE brand+price -> fail；未命中己方品牌的行业反差数字由 AI 判定通过（pass 并留痕）
    assert.equal(
      checkPriceRedline('我们的测试品牌云盘系统定价 299 元', { brand_words: ['测试品牌'] }).status,
      'fail'
    );
    const contrast = checkPriceRedline('某机构原价 199 的课被 9.9 转卖', { brand_words: ['测试品牌'] });
    assert.equal(contrast.status, 'pass');
    assert.match(contrast.detail, /行业反差/);

    // XHS external words + BILI desc 00:00
    const xhsRep = await runComplianceCheck(
      { platform: 'xhs_note', title: '用飞书网盘做防盗教程', desc_text: '告别百度网盘限速' },
      testCfg
    );
    assert.equal(xhsRep.result.checklist.find((r) => r.item === 'XHS_EXTERNAL_WORDS').status, 'fail');

    const biliRep = await runComplianceCheck(
      { platform: 'bilibili', title: '实测防盗方案', desc_text: '00:00 开场介绍\n01:20 演示' },
      testCfg
    );
    assert.equal(biliRep.result.checklist.find((r) => r.item === 'BILI_DESC_TS').status, 'fail');

    // CHAPTERS > 12 chars on douyin -> fail
    const chRel = '视频成片/bad-chapters.json';
    fs.writeFileSync(
      path.join(mockAssetRoot, chRel),
      JSON.stringify({
        douyin: {
          chapters: [{ index: 1, start_time: '00:00', start_seconds: 0, end_seconds: 30, title: '这是一个超过十二个字的超长章节标题' }],
        },
      })
    );
    const chRep = await runComplianceCheck(
      { platform: 'douyin', title: '测试视频', native_chapters_path: chRel, chapters_key: 'douyin' },
      testCfg
    );
    assert.equal(chRep.result.checklist.find((r) => r.item === 'CHAPTERS').status, 'fail');

    // Lead suggested reply linter
    assert.equal(lintSuggestedReply('加我微信 abc12345 领资料', 'douyin').ok, false);
    assert.equal(lintSuggestedReply('我整理了防盗清单，私信发你一份', 'douyin').ok, true);
  } finally {
    await env.cleanup();
  }
});

test('W207 CHAPTERS duration exemption (<60s / 60s boundary / missing duration / channels) & plain Chinese copy sync', async () => {
  const env = await createTestEnv();
  try {
    const mockAssetRoot = path.join(env.tmpDir, 'w207_assets');
    fs.mkdirSync(path.join(mockAssetRoot, '视频成片'), { recursive: true });
    // 构造一个最小合法 faststart MP4（moov 在 mdat 前）供视频路径存在性检查
    const mp4Buf = Buffer.concat([
      Buffer.from([0, 0, 0, 16, 0x66, 0x74, 0x79, 0x70, 0x69, 0x73, 0x6f, 0x6d, 0, 0, 0, 0]),
      Buffer.from([0, 0, 0, 8, 0x6d, 0x6f, 0x6f, 0x76]),
      Buffer.from([0, 0, 0, 8, 0x6d, 0x64, 0x61, 0x74]),
    ]);
    const vidRel = '视频成片/sample.mp4';
    fs.writeFileSync(path.join(mockAssetRoot, vidRel), mp4Buf);
    const testCfg = { ...env.cfg, asset_root: mockAssetRoot };
    const mkProbe = (duration, width = 1080, height = 1920) => async () => ({ width, height, duration, codec: 'h264' });
    const getCh = (rep) => rep.result.checklist.find((r) => r.item === 'CHAPTERS');

    // 1. 52.6 秒、无章节文件的抖音视频 -> pass 免检，不再是黄灯
    const r52 = await runComplianceCheck(
      { platform: 'douyin', title: '52.6秒短视频', video_path: vidRel },
      testCfg,
      { probeVideoFn: mkProbe(52.6) }
    );
    assert.deepEqual(getCh(r52), {
      item: 'CHAPTERS',
      status: 'pass',
      detail: '视频不到 1 分钟，平台暂不支持章节，免检',
    });

    // 2. 60 秒精确边界：59.9s 豁免，60.0s 不豁免亮黄灯
    const r599 = await runComplianceCheck(
      { platform: 'douyin', title: '59.9秒边界', video_path: vidRel },
      testCfg,
      { probeVideoFn: mkProbe(59.9) }
    );
    assert.equal(getCh(r599).status, 'pass');
    const r60 = await runComplianceCheck(
      { platform: 'douyin', title: '60秒整边界', video_path: vidRel },
      testCfg,
      { probeVideoFn: mkProbe(60.0) }
    );
    assert.deepEqual(getCh(r60), {
      item: 'CHAPTERS',
      status: 'warn',
      detail: '还没做视频章节。1 分钟以上的视频建议加，观众能直接跳到想看的部分',
    });

    // 3. 90 秒无章节 -> 黄灯，中文人话文案
    const r90NoCh = await runComplianceCheck(
      { platform: 'douyin', title: '90秒无章节视频', video_path: vidRel },
      testCfg,
      { probeVideoFn: mkProbe(90) }
    );
    assert.deepEqual(getCh(r90NoCh), {
      item: 'CHAPTERS',
      status: 'warn',
      detail: '还没做视频章节。1 分钟以上的视频建议加，观众能直接跳到想看的部分',
    });

    // 4. 时长缺失（无视频且无章节文件）-> 不豁免，走 warn
    const rNoDur = await runComplianceCheck({ platform: 'douyin', title: '拿不到时长视频' }, testCfg);
    assert.equal(getCh(rNoDur).status, 'warn');
    assert.equal(getCh(rNoDur).detail, '还没做视频章节。1 分钟以上的视频建议加，观众能直接跳到想看的部分');

    // 5. 90 秒 + 合法章节文件 -> pass，中文人话通过文案
    const okChRel = '视频成片/ok-chapters.json';
    fs.writeFileSync(
      path.join(mockAssetRoot, okChRel),
      JSON.stringify({
        douyin: {
          duration_seconds: 90,
          chapters: [
            { start_seconds: 0, end_seconds: 25, title: '开场痛点' },
            { start_seconds: 25, end_seconds: 60, title: '核心方案拆解' },
            { start_seconds: 60, end_seconds: 90, title: '实操总结' },
          ],
        },
      })
    );
    const r90Ok = await runComplianceCheck(
      { platform: 'douyin', title: '90秒有章节视频', video_path: vidRel, native_chapters_path: okChRel },
      testCfg,
      { probeVideoFn: mkProbe(90) }
    );
    assert.deepEqual(getCh(r90Ok), {
      item: 'CHAPTERS',
      status: 'pass',
      detail: '章节已加好，共 3 段，观众可跳段',
    });

    // 6. videoDuration 拿不到时退回 entry.duration_seconds (<60s 也免检)
    const shortEntryChRel = '视频成片/short-entry.json';
    fs.writeFileSync(
      path.join(mockAssetRoot, shortEntryChRel),
      JSON.stringify({
        douyin: {
          duration_seconds: 48,
          chapters: [{ start_seconds: 5, end_seconds: 48, title: '首段故意不为0但不到60秒应豁免' }],
        },
      })
    );
    const rFallbackDur = await runComplianceCheck(
      { platform: 'douyin', title: '无视频退回章节时长', native_chapters_path: shortEntryChRel },
      testCfg
    );
    assert.deepEqual(getCh(rFallbackDur), {
      item: 'CHAPTERS',
      status: 'pass',
      detail: '视频不到 1 分钟，平台暂不支持章节，免检',
    });

    // 7. 视频号无论时长（90s / 52.6s / 无时长）均免检
    const rCh90 = await runComplianceCheck(
      { platform: 'channels', title: '90秒视频号', video_path: vidRel },
      testCfg,
      { probeVideoFn: mkProbe(90, 1080, 1260) }
    );
    assert.deepEqual(getCh(rCh90), {
      item: 'CHAPTERS',
      status: 'pass',
      detail: '视频号没有章节入口，免检',
    });
    const rCh52 = await runComplianceCheck(
      { platform: 'channels', title: '52秒视频号', video_path: vidRel },
      testCfg,
      { probeVideoFn: mkProbe(52.6, 1080, 1260) }
    );
    assert.equal(getCh(rCh52).status, 'pass');
    const rChNoDur = await runComplianceCheck({ platform: 'channels', title: '无时长视频号' }, testCfg);
    assert.deepEqual(getCh(rChNoDur), {
      item: 'CHAPTERS',
      status: 'pass',
      detail: '视频号没有章节入口，免检',
    });

    // 8. 各类 fail 报错文案逐条校验
    const errCases = [
      {
        file: 'miss-key.json',
        content: JSON.stringify({ bilibili: { chapters: [{ start_seconds: 0, end_seconds: 90, title: '一段' }] } }),
        expected: '章节文件里没有 douyin 这一段平台的配置',
      },
      {
        file: 'bad-start.json',
        content: JSON.stringify({ douyin: { chapters: [{ start_seconds: 5, end_seconds: 90, title: '一段' }] } }),
        expected: '第 1 段必须从 0 秒开始',
      },
      {
        file: 'bad-order.json',
        content: JSON.stringify({
          douyin: {
            chapters: [
              { start_seconds: 0, end_seconds: 40, title: '一段' },
              { start_seconds: 40, end_seconds: 60, title: '二段' },
              { start_seconds: 35, end_seconds: 90, title: '三段' },
            ],
          },
        }),
        expected: '第 3 段的开始时间必须比上一段晚',
      },
      {
        file: 'bad-title.json',
        content: JSON.stringify({
          douyin: {
            chapters: [{ start_seconds: 0, end_seconds: 90, title: '这是一个超过十二个字的超长章节标题' }],
          },
        }),
        expected: '抖音第 1 段标题超过 12 个字，会被截断',
      },
      {
        file: 'bad-end.json',
        content: JSON.stringify({
          douyin: {
            chapters: [{ start_seconds: 0, end_seconds: 120, title: '一段' }],
          },
        }),
        expected: '最后一段结束时间 120 秒，超过了视频总长 90.0 秒',
      },
      {
        file: 'bad-json.json',
        content: '{not-valid-json',
        match: /^章节文件格式不对，读不出来：/,
      },
    ];
    for (const c of errCases) {
      const rel = `视频成片/${c.file}`;
      fs.writeFileSync(path.join(mockAssetRoot, rel), c.content);
      const rep = await runComplianceCheck(
        { platform: 'douyin', title: '异常章节测试', video_path: vidRel, native_chapters_path: rel },
        testCfg,
        { probeVideoFn: mkProbe(90) }
      );
      const ch = getCh(rep);
      assert.equal(ch.status, 'fail', `${c.file} 应判 fail`);
      if (c.expected) assert.equal(ch.detail, c.expected);
      if (c.match) assert.match(ch.detail, c.match);
    }

    // 9. zh-codes.mjs 与 public/components/i18n.js 同步且 CHAPTERS 标签为中文人话
    assert.equal(RULE_LABELS.CHAPTERS, '视频章节（时间戳）');
    const zhCodesBuf = fs.readFileSync(path.resolve('src/lib/zh-codes.mjs'));
    const i18nBuf = fs.readFileSync(path.resolve('public/components/i18n.js'));
    assert.equal(Buffer.compare(zhCodesBuf, i18nBuf), 0, 'zh-codes.mjs 与 public/components/i18n.js 必须逐字节一致');
  } finally {
    await env.cleanup();
  }
});
