#!/usr/bin/env node
// SPDX-License-Identifier: MIT | Copyright (c) 2026 OldBulls
// 轨道 2：5 个原创 MIT 原语断网独立 chrome-headless-shell 真渲染 + 末态 +36f 像素恒等校验 + ffmpeg 4x Lanczos 放大裁剪
// 用法：node scripts/test/video-components-v2190-render.mjs --out-dir <外部证据目录> [--chrome <独立chrome-headless-shell路径>]
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..', '..');

function parseArgs(argv) {
  const opts = {
    primitivesDir: path.join(REPO_ROOT, 'templates', 'video-components', 'original', 'primitives'),
    outDir: path.join(os.tmpdir(), 'dsbot-hive-v2190-render-evidence'),
    headlessChromeMod: path.join(
      REPO_ROOT,
      'templates',
      'workbench-shell',
      'src',
      'adapters',
      'media',
      'headless-chrome.mjs',
    ),
    chromeBin: process.env.WB_CHROME_PATH || '',
  };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === '--primitives-dir') opts.primitivesDir = path.resolve(argv[++i]);
    else if (a === '--out-dir') opts.outDir = path.resolve(argv[++i]);
    else if (a === '--headless-mod') opts.headlessChromeMod = path.resolve(argv[++i]);
    else if (a === '--chrome') opts.chromeBin = path.resolve(argv[++i]);
    else if (a === '--help' || a === '-h') {
      console.log(
        'Usage: node scripts/test/video-components-v2190-render.mjs --out-dir <dir> [--chrome <headless-bin>] [--primitives-dir <dir>]',
      );
      process.exit(0);
    }
  }
  return opts;
}

const sha256File = (p) => crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');

const ALL_SKINS = ['clean-product-glass', 'obsidian-terminal', 'alert-ledger', 'warm-editorial'];

const CASES = [
  {
    id: 'blind-slot-reveal-matrix',
    short: 'blind',
    file: 'blind-slot-reveal-matrix.mjs',
    computeExport: 'computeBlindSlotMatrixState',
    renderExport: 'renderBlindSlotMatrixMarkup',
    defaultSkin: 'obsidian-terminal',
    startFrame: 6,
    midFrame: 59,
    fixture16: {
      orientation: '16:9',
      skinId: 'obsidian-terminal',
      headerTitle: '自动化出片五项视觉门禁',
      headerSub: 'VISUAL QUALITY GATES',
      revealBlurPx: 12,
      revealDurationFrames: 10,
      slots: [
        { num: '01', dimension: '字数密度', subLabel: 'COPY LIMIT', revealAtSec: 0.6, specimenKind: 'metric_pair', specimenPayload: { primary: '2–6 字', secondary: '严禁顶标复读字幕' }, verdictPill: '单屏只亮核心词' },
        { num: '02', dimension: '色彩配额', subLabel: 'PALETTE', revealAtSec: 1.6, specimenKind: 'palette_bars', specimenPayload: { primary: '单强调色', values: [48, 52, 56, 92, 60] }, verdictPill: '主色仅给焦点项' },
        { num: '03', dimension: '安全边界', subLabel: 'SAFE ZONE', revealAtSec: 2.6, specimenKind: 'badge_contrast', specimenPayload: { primary: '808 px', secondary: '竖屏两侧各留 116px' }, verdictPill: '全面屏零裁字' },
        { num: '04', dimension: '过渡语法', subLabel: 'TRANSITION', revealAtSec: 3.6, specimenKind: 'spark_trend', specimenPayload: { primary: '10 帧渐清', values: [18, 35, 42, 68, 88] }, verdictPill: '模糊显影零弹跳' },
        { num: '05', dimension: '停顿窗口', subLabel: 'HOLD TIME', revealAtSec: 4.6, specimenKind: 'metric_pair', specimenPayload: { primary: '≥ 1.2 秒', secondary: '末态完全静止零抖动' }, verdictPill: '读完再切镜' },
      ],
    },
    fixture9: {
      orientation: '9:16',
      skinId: 'obsidian-terminal',
      headerTitle: '自动化出片四项视觉门禁',
      headerSub: 'VISUAL QUALITY GATES',
      revealBlurPx: 12,
      revealDurationFrames: 10,
      slots: [
        { num: '01', dimension: '字数密度', subLabel: 'COPY LIMIT', revealAtSec: 0.6, specimenKind: 'metric_pair', specimenPayload: { primary: '2–6 字', secondary: '严禁顶标复读字幕' }, verdictPill: '单屏只亮核心词' },
        { num: '02', dimension: '色彩配额', subLabel: 'PALETTE', revealAtSec: 1.8, specimenKind: 'palette_bars', specimenPayload: { primary: '单强调色', values: [48, 52, 56, 92, 60] }, verdictPill: '主色仅给焦点项' },
        { num: '03', dimension: '安全边界', subLabel: 'SAFE ZONE', revealAtSec: 3.0, specimenKind: 'badge_contrast', specimenPayload: { primary: '808 px', secondary: '竖屏两侧各留 116px' }, verdictPill: '全面屏零裁字' },
        { num: '04', dimension: '过渡语法', subLabel: 'TRANSITION', revealAtSec: 4.2, specimenKind: 'spark_trend', specimenPayload: { primary: '10 帧渐清', values: [18, 35, 42, 68, 88] }, verdictPill: '模糊显影零弹跳' },
      ],
    },
    crop16: { x: 1450, y: 580, w: 340, h: 270, note: 'N=5最右列定论胶囊与圆角' },
    crop9: { x: 600, y: 1120, w: 340, h: 280, note: '9:16横卡右栏胶囊与边角' },
  },
  {
    id: 'strike-to-rulebook-ledger',
    short: 'strike',
    file: 'strike-to-rulebook-ledger.mjs',
    computeExport: 'computeStrikeRulebookState',
    renderExport: 'renderStrikeRulebookMarkup',
    defaultSkin: 'clean-product-glass',
    startFrame: 10,
    midFrame: 128,
    fixture16: {
      orientation: '16:9',
      skinId: 'clean-product-glass',
      antiPatterns: [
        { num: '01', badPractice: '每句旁白频繁切换全屏底色', strikeAtSec: 0.6, mappedRuleKey: '同段锁定舞台', mappedRuleDesc: '20 秒内保持同一底板仅演进局部状态' },
        { num: '02', badPractice: '手绘虚假按钮与无出处统计图', strikeAtSec: 1.6, mappedRuleKey: '真源证据准入', mappedRuleDesc: '仅允许接入 2x 脱敏实机截图与可核查数据' },
        { num: '03', badPractice: '顶部大字逐字照抄底部字幕', strikeAtSec: 2.6, mappedRuleKey: '零复读信息层', mappedRuleDesc: '舞台主区最多点亮一个 6 字内核心词' },
        { num: '04', badPractice: '省略末态阅读保护直接硬切', strikeAtSec: 3.4, mappedRuleKey: '末态停稳保护', mappedRuleDesc: '全部动效收敛后保持至少 1.2 秒零运动' },
      ],
      dockToRulebookAtSec: 4.0,
      rulebookTitle: '团队自动化交付门禁清单',
      baselineRules: [
        { ruleKey: '母带响度保护', ruleDesc: '统一归一至 -16 LUFS · 真峰值 ≤ -2 dBTP' },
        { ruleKey: '双语时钟隔离', ruleDesc: '译文严禁回写原声词级时间戳' },
        { ruleKey: '离线确定性', ruleDesc: '同帧输出字节级恒等零网络请求' },
      ],
      baseRuleCount: 38,
    },
    fixture9: null,
    crop16: { x: 640, y: 110, w: 360, h: 280, note: '16:9 40px隔离带与删除线/手册衔接' },
    crop9: { x: 116, y: 500, w: 420, h: 280, note: '9:16 40px垂直隔离带与规则表头/换行' },
  },
  {
    id: 'wallclock-milestone-sprint',
    short: 'wallclock',
    file: 'wallclock-milestone-sprint.mjs',
    computeExport: 'computeWallclockSprintState',
    renderExport: 'renderWallclockSprintMarkup',
    defaultSkin: 'obsidian-terminal',
    startFrame: 6,
    midFrame: 66,
    fixture16: {
      orientation: '16:9',
      skinId: 'obsidian-terminal',
      contextStatusTag: '夜间定时流水线 · 零人工干预',
      milestones: [
        { clockHHMM: '23:30', label: '触发任务', actorTag: '人工', artifactIcon: 'doc', cueSec: 0.3 },
        { clockHHMM: '23:44', label: '语料清洗', actorTag: '自动', artifactIcon: 'code', cueSec: 1.2 },
        { clockHHMM: '00:18', label: '语音对齐', actorTag: '自动', artifactIcon: 'wave', cueSec: 2.1 },
        { clockHHMM: '00:52', label: '门禁质检', actorTag: '自动', artifactIcon: 'check', cueSec: 3.0 },
        { clockHHMM: '01:12', label: '草稿就绪', actorTag: '自动', artifactIcon: 'package', cueSec: 3.9 },
      ],
      summaryBracketCueSec: 4.4,
      headlineElapsedText: '不到 2 小时全部就绪',
    },
    fixture9: {
      orientation: '9:16',
      skinId: 'obsidian-terminal',
      contextStatusTag: '夜间定时流水线 · 零人工干预',
      milestones: [
        { clockHHMM: '23:30', label: '触发任务', actorTag: '人工', artifactIcon: 'doc', cueSec: 0.3 },
        { clockHHMM: '23:44', label: '语料清洗', actorTag: '自动', artifactIcon: 'code', cueSec: 1.1 },
        { clockHHMM: '00:18', label: '语音对齐', actorTag: '自动', artifactIcon: 'wave', cueSec: 1.9 },
        { clockHHMM: '00:52', label: '门禁质检', actorTag: '自动', artifactIcon: 'check', cueSec: 2.7 },
        { clockHHMM: '01:12', label: '草稿就绪', actorTag: '自动', artifactIcon: 'package', cueSec: 3.5 },
        { clockHHMM: '01:35', label: '归档入库', actorTag: '自动', artifactIcon: 'check', cueSec: 4.3 },
      ],
      summaryBracketCueSec: 4.8,
      headlineElapsedText: '2 小时 5 分全部就绪',
    },
    crop16: { x: 760, y: 630, w: 400, h: 220, note: '16:9底部方括号与实测耗时结论' },
    crop9: { x: 116, y: 1140, w: 440, h: 280, note: '9:16极限6节点末行与底卡24px净距' },
  },
  {
    id: 'detour-vs-direct-path-stage',
    short: 'detour',
    file: 'detour-vs-direct-path-stage.mjs',
    computeExport: 'computeDetourDirectState',
    renderExport: 'renderDetourDirectMarkup',
    defaultSkin: 'clean-product-glass',
    startFrame: 20,
    midFrame: 78,
    fixture16: {
      orientation: '16:9',
      skinId: 'clean-product-glass',
      startNodeLabel: '原始文稿',
      endNodeLabel: '合规成片',
      detourHops: ['多软件来回导文件', '逐帧手拉关键帧', '肉眼排查字幕折行'],
      detourCaption: '传统串行链路 · 返工重灾区',
      directMechanismLabel: '词级时间轴直驱参数化组件',
      directVerdictBadge: '最短直达路径',
      shootDirectAtSec: 2.4,
    },
    fixture9: null,
    crop16: { x: 740, y: 560, w: 440, h: 230, note: '16:9直达箭线与机制胶囊/结论徽章' },
    crop9: { x: 340, y: 700, w: 420, h: 260, note: '9:16左右双轨40px中缝与胶囊无越界' },
  },
  {
    id: 'synced-excerpt-metric-plaque',
    short: 'synced',
    file: 'synced-excerpt-metric-plaque.mjs',
    computeExport: 'computeSyncedExcerptState',
    renderExport: 'renderSyncedExcerptMarkup',
    defaultSkin: 'warm-editorial',
    startFrame: 10,
    midFrame: 72,
    fixture16: {
      orientation: '16:9',
      skinId: 'warm-editorial',
      docTitle: '本地文档直读检索压测报告（节选）',
      sourceCitation: '数据来源：本机 200 页 PDF 离线基准实测（2026-12）',
      paperTiltDeg: -1.2,
      paragraphs: [
        { id: 'p1', beforeText: '基线对照组采用传统整包拉取方案：', highlightSpan: '完整下载并解析全量页面平均耗时 4,820 毫秒', afterText: '，期间产生大量冗余磁盘占用。' },
        { id: 'p2', beforeText: '切换为目录索引按需直读方案后：', highlightSpan: '定向定位章节并提取原文摘要仅需 310 毫秒', afterText: '，全程免落地临时大文件且结果行号可追溯。' },
      ],
      metricLabel: '单次检索响应耗时',
      metricUnit: '毫秒',
      initialMetricValue: 5000,
      cues: [
        { paragraphId: 'p1', cueSec: 0.6, targetMetricValue: 4820, deltaTag: '传统整包基线' },
        { paragraphId: 'p2', cueSec: 2.2, targetMetricValue: 310, deltaTag: '耗时直降 93.6%' },
      ],
    },
    fixture9: null,
    crop16: { x: 180, y: 310, w: 440, h: 280, note: '16:9微倾文献窗跨行荧光笔刷与折行' },
    crop9: { x: 116, y: 950, w: 460, h: 320, note: '9:16正交文献底栏出处与下方读数铭牌' },
  },
];

function wrapHtml(sectionHtml) {
  return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><style>html,body{margin:0;padding:0;overflow:hidden;background:#000}</style></head><body>${sectionHtml}</body></html>`;
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  const absOut = path.resolve(opts.outDir);
  if (absOut === REPO_ROOT || absOut.startsWith(REPO_ROOT + path.sep)) {
    throw new Error('拒绝将真渲染产物写入仓库目录内，请通过 --out-dir 指定外部目录');
  }
  const { renderHtmlToPngWithChrome, detectChromeBinary } = await import(pathToFileURL(opts.headlessChromeMod).href);

  const probe = detectChromeBinary({ explicitPath: opts.chromeBin });
  if (!probe.found) {
    throw new Error(`未找到可用的独立 chrome-headless-shell：${probe.installGuide}`);
  }

  fs.rmSync(absOut, { recursive: true, force: true });
  const framesDir = path.join(absOut, 'frames');
  const freezeDir = path.join(absOut, 'freeze-check');
  const skinsDir = path.join(absOut, 'skins');
  const cropsDir = path.join(absOut, 'crops-4x');
  for (const d of [framesDir, freezeDir, skinsDir, cropsDir]) {
    fs.mkdirSync(d, { recursive: true });
  }

  const tmpHtmlDir = fs.mkdtempSync(path.join(os.tmpdir(), 'hive-v2190-html-'));
  const renderOne = (sectionHtml, outPath, width, height) => {
    const htmlPath = path.join(tmpHtmlDir, `${path.basename(outPath, '.png')}.html`);
    fs.writeFileSync(htmlPath, wrapHtml(sectionHtml), 'utf8');
    const meta = renderHtmlToPngWithChrome({
      chromeBin: probe.path,
      htmlPath,
      outPath,
      width,
      height,
      virtualTimeBudgetMs: 1200,
    });
    return { path: outPath, ...meta, sha256: sha256File(outPath) };
  };

  const report = {
    renderedAt: new Date().toISOString(),
    keyframeCount: 0,
    freezeChecks: [],
    skinChecks: [],
    crops4x: [],
    keyframes: [],
  };

  try {
    for (const spec of CASES) {
      const mod = await import(pathToFileURL(path.join(opts.primitivesDir, spec.file)).href);
      const compute = mod[spec.computeExport];
      const render = mod[spec.renderExport];

      for (const orientation of ['16:9', '9:16']) {
        const w = orientation === '16:9' ? 1920 : 1080;
        const h = orientation === '16:9' ? 1080 : 1920;
        const tag = orientation === '16:9' ? '16x9' : '9x16';
        const baseFix = orientation === '16:9'
          ? spec.fixture16
          : (spec.fixture9 || { ...spec.fixture16, orientation: '9:16' });

        const st0 = compute({ ...baseFix, frame: 0, fps: 30 });
        const freezeF = st0.freezeFrom30;

        const shots = [
          ['start', spec.startFrame],
          ['mid', spec.midFrame],
          ['end', freezeF + 18],
        ];
        let endPath = '';
        for (const [phase, frame] of shots) {
          const html = render(baseFix, {}, { frame, fps: 30 });
          const outPath = path.join(framesDir, `${spec.short}_${tag}_${phase}.png`);
          const res = renderOne(html, outPath, w, h);
          report.keyframes.push({ id: spec.id, orientation, phase, frame, ...res });
          if (phase === 'end') endPath = outPath;
        }

        const htmlF0 = render(baseFix, {}, { frame: freezeF, fps: 30 });
        const htmlF36 = render(baseFix, {}, { frame: freezeF + 36, fps: 30 });
        const pF0 = path.join(freezeDir, `${spec.short}_${tag}_f${freezeF}.png`);
        const pF36 = path.join(freezeDir, `${spec.short}_${tag}_f${freezeF + 36}.png`);
        const rF0 = renderOne(htmlF0, pF0, w, h);
        const rF36 = renderOne(htmlF36, pF36, w, h);
        const identical = rF0.sha256 === rF36.sha256;
        report.freezeChecks.push({
          id: spec.id,
          orientation,
          freezeFrom30: freezeF,
          shaF0: rF0.sha256,
          shaF36: rF36.sha256,
          identical,
        });
        if (!identical) {
          throw new Error(`末态静止像素不一致：${spec.id} ${orientation} f=${freezeF} vs +36`);
        }

        const crop = orientation === '16:9' ? spec.crop16 : spec.crop9;
        const cropOut = path.join(cropsDir, `${spec.short}_${tag}_4x.png`);
        execFileSync(
          'ffmpeg',
          [
            '-y', '-loglevel', 'error',
            '-i', endPath,
            '-vf', `crop=${crop.w}:${crop.h}:${crop.x}:${crop.y},scale=iw*4:ih*4:flags=lanczos`,
            cropOut,
          ],
          { shell: false, windowsHide: true },
        );
        report.crops4x.push({
          id: spec.id,
          orientation,
          note: crop.note,
          crop,
          path: cropOut,
          bytes: fs.statSync(cropOut).size,
          sha256: sha256File(cropOut),
        });
      }

      const st16 = compute({ ...spec.fixture16, frame: 0, fps: 30 });
      for (const skinId of ALL_SKINS) {
        if (skinId === spec.defaultSkin) continue;
        const inp = { ...spec.fixture16, skinId };
        const html = render(inp, { id: skinId }, { frame: st16.freezeFrom30 + 18, fps: 30 });
        const outPath = path.join(skinsDir, `${spec.short}_${skinId}.png`);
        const res = renderOne(html, outPath, 1920, 1080);
        report.skinChecks.push({ id: spec.id, skinId, ...res });
      }
    }
  } finally {
    fs.rmSync(tmpHtmlDir, { recursive: true, force: true });
  }

  report.keyframeCount = report.keyframes.length;
  const manifestPath = path.join(absOut, 'render-manifest.json');
  fs.writeFileSync(manifestPath, JSON.stringify(report, null, 2) + '\n', 'utf8');
  console.log(JSON.stringify({
    ok: true,
    keyframes: report.keyframes.length,
    freezeChecks: report.freezeChecks.length,
    freezeAllIdentical: report.freezeChecks.every((x) => x.identical),
    skinChecks: report.skinChecks.length,
    crops4x: report.crops4x.length,
    manifestPath,
  }, null, 2));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
