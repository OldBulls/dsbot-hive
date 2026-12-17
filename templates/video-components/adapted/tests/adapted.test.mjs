import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { SKIN_IDS, SKINS, resolveSkinTokens } from '../_shared/skins.ts';
import { normalizeSingleLineSubtitle, resolveSafeZone } from '../_shared/safety.ts';
import {
  computeComparisonDots,
  computeParallaxDrifts,
  computeTimelineGeometry,
  computeVerticalSafeLayout,
  validateVerticalSubtitle,
} from '../muzhi-knowledge-pilot/src/layout.ts';
import { createPilotTheme, pilotBackdropCss } from '../muzhi-knowledge-pilot/src/theme.ts';
import {
  buildCountParticlePlan,
  buildFocusHandoffPlan,
  buildListToCanvasPlan,
  buildPolarContourPlan,
  buildStarContourRadii,
} from '../muzhi-semantic-actions/src/layout.ts';
import {
  buildPresetCameraKeyframes,
  computeDeskCardDimensions,
  evaluateCameraRig3D,
  resolveStage3DLighting,
  validateCameraKeyframes3D,
} from '../video-shotcraft-3d/src/stage3d-math.ts';
import {
  computeInverseScaledCursor,
  evaluateScrollBrake,
  resolveSafeVideoFrames,
  sampleCaptureCamera,
  validateCaptureMotionPacing,
  validateSafeRangeSec,
} from '../shotcraft-x-muzhi-capture/src/capture-math.ts';
import {
  checkMetricHoldBudget,
  computeDigitRollColumns,
  computeSafeSubtitleLayout,
} from '../video-shotcraft-hud/src/hud-math.ts';
import {
  buildInkPressTimeline,
  parseAccentSegments,
  validateInkPressConfig,
} from '../video-shotcraft-ink-press/src/promo-config.ts';

const ADAPTED_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

test('_shared: 4 套皮肤全部可用且零受限字体', () => {
  assert.deepEqual([...SKIN_IDS].sort(), [
    'alert-ledger',
    'clean-product-glass',
    'obsidian-terminal',
    'warm-editorial',
  ]);
  for (const id of SKIN_IDS) {
    const s = resolveSkinTokens(id);
    assert.equal(s.id, id);
    const fonts = `${s.fontDisplay} ${s.fontBody} ${s.fontMono}`;
    assert.equal(/MiSans|RuiZi|Alimama/i.test(fonts), false, `皮肤 ${id} 不得含受限字体`);
  }
  assert.throws(() => resolveSkinTokens('nonexistent-skin'));
});

test('_shared: 20:9 竖屏安全区与竖屏 <=14 字 / 横屏 <=20 字单行字幕约束', () => {
  const vSafe = resolveSafeZone('vertical', 200);
  assert.equal(vSafe.width, 1080);
  assert.equal(vSafe.height, 1920);
  assert.equal(vSafe.bottom, 380, '竖屏安全底距不得低于 380px');

  const okV = normalizeSingleLineSubtitle('先把三个判断条件拆清楚。', 'vertical', { strict: true });
  assert.equal(okV.ok, true);
  assert.equal(okV.text, '先把三个判断条件拆清楚');
  assert.equal(okV.charCount, 11);

  assert.throws(
    () => normalizeSingleLineSubtitle('这是一条故意超过十四个字的竖屏单行字幕文案测试', 'vertical', { strict: true }),
    /竖屏单行字幕超长/,
  );

  const okL = normalizeSingleLineSubtitle('二十字以内横屏中文主字幕刚好达标！', 'landscape', { strict: true });
  assert.equal(okL.ok, true);
  assert.equal(okL.text, '二十字以内横屏中文主字幕刚好达标');
  assert.equal(okL.charCount, 16);

  assert.throws(
    () => normalizeSingleLineSubtitle('这是一条明显超过二十个字上限的横屏中文单行主字幕校验用例', 'landscape', { strict: true }),
    /横屏单行字幕超长/,
  );

  assert.throws(
    () => normalizeSingleLineSubtitle('第一行\n第二行', 'vertical', { strict: true }),
    /换行符/,
  );
});

test('P0-1 muzhi-knowledge-pilot: 1080x1920 竖屏安全区、4 套皮肤与三组件纯逻辑', () => {
  const layout = computeVerticalSafeLayout(320);
  assert.equal(layout.width, 1080);
  assert.equal(layout.height, 1920);
  assert.equal(layout.bottom, 380);
  assert.ok(layout.subtitleBottomY >= 380);

  const drifts0 = computeParallaxDrifts(0);
  const driftsEnd = computeParallaxDrifts(120);
  assert.ok(drifts0.foregroundDrift > drifts0.middleDrift && drifts0.middleDrift > drifts0.backgroundDrift);
  assert.equal(driftsEnd.titleIn, 1);

  const tl = computeTimelineGeometry(3, 400);
  assert.ok(tl.trackTop + tl.trackSpan < tl.layout.contentBottomY);
  assert.ok(tl.footerTop < tl.layout.contentBottomY);

  const cmp = computeComparisonDots(140, layout.contentWidth);
  assert.equal(cmp.dots.length, 24);
  assert.equal(cmp.gather, 1);
  assert.equal(cmp.verified, 1);

  for (const id of SKIN_IDS) {
    const theme = createPilotTheme(id);
    assert.equal(theme.skinId, id);
    assert.match(pilotBackdropCss(theme), /linear-gradient/);
  }

  assert.equal(validateVerticalSubtitle('先拆清三个判断条件。', true)?.text, '先拆清三个判断条件');
  assert.throws(() => validateVerticalSubtitle('超过十四个字的竖屏单行字幕肯定被门禁拦截掉', true));
});

test('P0-2 muzhi-semantic-actions: list-to-canvas-flow 与 FocusHandoff 几何及帧序满足上游不变量', () => {
  for (const orientation of ['landscape', 'vertical']) {
    const plan = buildListToCanvasPlan({
      orientation,
      activeIndex: 1,
      items: [
        { id: 'a', label: '步骤一', detailBody: '说明一' },
        { id: 'b', label: '步骤二', detailBody: '说明二' },
        { id: 'c', label: '步骤三', detailBody: '说明三' },
      ],
    });
    assert.equal(plan.items.length, 3);
    for (const item of plan.items) {
      assert.ok(item.departAt >= item.checkAt + 4);
      assert.ok(item.arriveAt >= item.departAt + 12);
      for (const rect of [item.source, item.target]) {
        assert.ok(rect.x >= 0 && rect.y >= 0);
        assert.ok(rect.x + rect.width <= plan.width);
        assert.ok(rect.y + rect.height <= plan.height);
        if (orientation === 'vertical') {
          assert.ok(rect.y + rect.height <= plan.height - 380, '竖屏卡片不得侵入底部 380px 安全区');
        }
      }
    }
    assert.notDeepEqual(plan.items[1].source, plan.items[1].target);
    assert.deepEqual(plan.items[0].source, plan.items[0].target);
  }

  const fh = buildFocusHandoffPlan({ orientation: 'vertical', fromHoldFrames: 30, handoffFrames: 24 });
  const e = fh.events;
  assert.ok(e.fromHoldUntil < e.toStart);
  assert.ok(e.toStart < e.fromGoneAt);
  assert.ok(e.fromGoneAt < e.toSettledAt);
  assert.ok(e.toSettledAt - e.toStart >= 8);
  assert.ok(fh.minTotalFrames - e.toSettledAt >= 26);

  // PolarContourMorphStage pure planner & upstream invariants
  for (const orientation of ['landscape', 'vertical']) {
    const polar = buildPolarContourPlan({
      orientation,
      fromScores: [0.35, 0.5, 0.3, 0.45, 0.28, 0.4],
      toScores: [0.92, 0.84, 0.95, 0.8, 0.9, 0.86],
      sampleCount: 64,
      subtitle: orientation === 'vertical' ? '六维能力同步提升' : '六个关键维度同步拉齐到可复检标准',
    });
    assert.equal(polar.fromRadii.length, 64);
    assert.equal(polar.toRadii.length, 64);
    const maxR = Math.max(...polar.fromRadii, ...polar.toRadii);
    assert.ok(polar.center.x - maxR >= 0 && polar.center.x + maxR <= polar.svgWidth);
    assert.ok(polar.center.y - maxR >= 0 && polar.center.y + maxR <= polar.svgHeight);
    assert.ok(polar.events.morphEnd > polar.events.morphStart);
    assert.ok(polar.events.readUntil >= polar.events.morphEnd + 12);
    if (orientation === 'vertical') {
      assert.ok(polar.stageRect.y + polar.stageRect.height <= polar.height - 380);
    }
  }
  assert.equal(buildStarContourRadii([0.4, 0.8, 0.6, 0.9], 200, 32).length, 32);
  assert.throws(() =>
    buildPolarContourPlan({
      fromScores: [0.4, 0.5, 0.6],
      toScores: [0.7, 0.8],
    }),
  );

  // CountParticleFillStage pure planner & upstream invariants
  for (const orientation of ['landscape', 'vertical']) {
    const countPlan = buildCountParticlePlan({
      orientation,
      layout: 'unit-columns',
      columns: [
        { id: 'a', label: '方案甲', value: 20 },
        { id: 'b', label: '方案乙', value: 10 },
        { id: 'c', label: '方案丙', value: 4 },
      ],
      particleValue: 2,
      unit: '小时',
      basis: '每粒代表 2 小时',
      dataStatus: 'illustrative',
      subtitle: orientation === 'vertical' ? '每粒严格对应单位' : '每颗颗粒严格对应真实耗时单位',
    });
    assert.equal(countPlan.totalGrains, 17);
    assert.equal(countPlan.maxColumnGrains, 10);
    assert.ok(countPlan.svgRect.width >= 680 && countPlan.svgRect.height >= 600);
    assert.ok(countPlan.events.readUntil >= countPlan.events.fallEnd + 15);
    if (orientation === 'vertical') {
      assert.ok(countPlan.svgRect.y + countPlan.svgRect.height <= countPlan.height - 380);
    }
  }
  // Measured sourcePath + SHA-256 validation
  const measuredOk = buildCountParticlePlan({
    columns: [{ id: 'm1', label: '实测组', value: 30 }],
    particleValue: 5,
    unit: '份',
    basis: '实测统计',
    dataStatus: 'measured',
    sourcePath: 'data/metrics.json',
    sourceSha256: 'a'.repeat(64),
  });
  assert.equal(measuredOk.totalGrains, 6);
  assert.throws(() =>
    buildCountParticlePlan({
      columns: [{ id: 'm1', label: '实测组', value: 30 }],
      particleValue: 5,
      unit: '份',
      basis: '实测统计',
      dataStatus: 'measured',
      sourcePath: '/abs/forbidden.json',
      sourceSha256: 'a'.repeat(64),
    }),
  );
  assert.throws(() =>
    buildCountParticlePlan({
      columns: [{ id: 'bad', label: '不可整除', value: 7 }],
      particleValue: 2,
      unit: '份',
      basis: '测试',
      dataStatus: 'illustrative',
    }),
  );
});

test('P1 相机拒绝无效帧号，保留有限分数帧', () => {
  const keyframes = buildPresetCameraKeyframes('hero-glide', 90);
  for (const frame of [NaN, Infinity, -Infinity, undefined, null, '1']) {
    for (const shake of [0, 0.012]) {
      assert.throws(() => evaluateCameraRig3D({ keyframes, frame, shake }), /frame 必须为有限数/);
    }
  }
  assert.ok(evaluateCameraRig3D({ keyframes, frame: 49.5, shake: 0.012 }).pos.every(Number.isFinite));
});

test('P1 相机入口和六份本地依赖均与目录登记一致', () => {
  const root = path.resolve(ADAPTED_ROOT, '..');
  const catalog = JSON.parse(fs.readFileSync(path.join(root, 'catalog.json'), 'utf8'));
  const card = catalog.components.find(c => c.id === 'adapted-p1-shotcraft-3d-desk-card');
  const dependencies = card.dependencySha256;
  assert.equal(Object.keys(dependencies).length, 6);
  assert.ok(dependencies['adapted/video-shotcraft-3d/src/stage3d-math.ts']);
  for (const [file, expected] of Object.entries({ ...dependencies, [card.sourcePath]: card.sha256 })) {
    const bytes = fs.readFileSync(path.join(root, file));
    assert.equal(crypto.createHash('sha256').update(bytes).digest('hex'), expected, file);
  }
});

test('P1 低频漂移：静止机位仍有微动，位移、加速度与反向次数受限', () => {
  const keyframes = [{ frame: 0, pos: [0, 0, 3], look: [0, 0, 0] }];
  const shake = 0.012;
  for (const fps of [24, 30, 60]) {
    const poses = Array.from({ length: 10 * fps + 1 }, (_, frame) =>
      evaluateCameraRig3D({ keyframes, shake, frame, fps }));
    for (const axis of [0, 1]) {
      const x = poses.map(p => p.pos[axis]);
      assert.ok(Math.max(...x) - Math.min(...x) > shake * 0.6);
      assert.ok(x.every(v => Math.abs(v) <= shake));
      assert.ok(poses.every(p => Math.abs(p.look[axis] - p.pos[axis] * 0.25) < 1e-12));
      const velocity = x.slice(1).map((v, i) => (v - x[i]) * fps);
      assert.ok(velocity.every(v => Math.abs(v) <= 0.024), '单帧位移过大');
      const changes = velocity.slice(1).filter((v, i) => v * velocity[i] < 0);
      assert.ok(changes.length <= 9, '十秒内高频反向');
      assert.ok(velocity.slice(1).every((v, i) => Math.abs(v - velocity[i]) * fps < 0.05));
    }
  }
  assert.deepEqual(evaluateCameraRig3D({ keyframes, frame: 17, shake: 0 }).pos, [0, 0, 3]);
  for (const fps of [0, -1, Infinity, NaN]) {
    assert.throws(() => evaluateCameraRig3D({ keyframes, frame: 1, fps, shake }), /fps/);
  }
});

test('P1 预设运镜：24、30、60 帧每秒在三秒内所有共有采样点的姿态一致', () => {
  for (const preset of ['hero-glide', 'overhead-drop', 'graze-orbit']) {
    for (const orientation of ['landscape', 'vertical']) {
      const sample = (fps, tick) => {
        const keyframes = buildPresetCameraKeyframes(preset, fps * 3, orientation);
        const {pos, look, fov} = evaluateCameraRig3D({ keyframes, fps, frame: tick * fps / 6, shake: 0.012 });
        return [...pos, ...look, fov];
      };
      for (let tick = 0; tick <= 18; tick++) {
        const reference = sample(30, tick);
        for (const fps of [24, 60]) {
          assert.ok(sample(fps, tick).every((v, i) => Math.abs(v - reference[i]) < 1e-10),
            `${preset} / ${orientation} / ${fps} / ${tick}`);
        }
      }
    }
  }
});

test('P1 video-shotcraft-3d: 3D 相机关键帧、无副作用手持漂移、卡片尺寸与 4 套皮肤灯光', () => {
  for (const preset of ['hero-glide', 'overhead-drop', 'graze-orbit']) {
    for (const orientation of ['landscape', 'vertical']) {
      const kfs = buildPresetCameraKeyframes(preset, 90, orientation);
      assert.equal(validateCameraKeyframes3D(kfs).ok, true);
      const p0 = evaluateCameraRig3D({ keyframes: kfs, frame: 0, shake: 0 });
      const pMid1 = evaluateCameraRig3D({ keyframes: kfs, frame: 45, shake: 0.015 });
      const pMid2 = evaluateCameraRig3D({ keyframes: kfs, frame: 45, shake: 0.015 });
      assert.deepEqual(pMid1, pMid2, '同帧重复求值不得发生向量原地累加漂移');
      assert.equal(p0.fov, kfs[0].fov);
    }
  }

  assert.equal(validateCameraKeyframes3D([]).ok, false);
  assert.equal(
    validateCameraKeyframes3D([
      { frame: 20, pos: [0, 2, 2], look: [0, 0, 0] },
      { frame: 10, pos: [0, 2, 2], look: [0, 0, 0] },
    ]).ok,
    false,
  );

  const dims = computeDeskCardDimensions(16 / 10, 3.2);
  assert.equal(dims.width, 3.2);
  assert.equal(dims.height, 2);

  for (const id of SKIN_IDS) {
    const light = resolveStage3DLighting(id);
    assert.equal(light.skinId, id);
    assert.ok(light.ambientIntensity > 0 && light.keyLightIntensity > 0);
  }
});

test('P0-4 shotcraft-x-muzhi-capture: 布局级 CSS zoom、光标逆缩放、滚动制动与 safeRangeSec 凭证物理裁切', () => {
  // 1) Layout-level CSS zoom framing identity: (cx + tx) * zoom === vw/2
  for (const [vw, vh] of [[1920, 1080], [1080, 1920]]) {
    const cam = sampleCaptureCamera({
      viewportWidth: vw,
      viewportHeight: vh,
      frame: 20,
      keys: [
        { frame: 0, cx: vw / 2, cy: vh / 2, zoom: 1.0 },
        { frame: 20, cx: 820, cy: 430, zoom: 2.2, rotX: 6, rotY: -10 },
      ],
    });
    assert.equal(cam.has3D, true);
    assert.ok(Math.abs((cam.cx + cam.translateX) * cam.zoom - vw / 2) < 1e-6);
    assert.ok(Math.abs((cam.cy + cam.translateY) * cam.zoom - vh / 2) < 1e-6);

    // 2) Inverse-scaled cursor remains exact screen pixel size across zooms
    const cur = computeInverseScaledCursor({ x: 820, y: 430, zoom: cam.zoom, desiredScreenSizePx: 44 });
    assert.ok(Math.abs(cur.effectiveScreenSizePx - 44) < 1e-6);
    assert.ok(Math.abs(cur.innerSizePx - 20) < 1e-6);
  }

  // 3) Scroll brake via untouched SceneCoordinate.ts
  const sb = evaluateScrollBrake(
    {
      contentHeight: 2600,
      viewportHeight: 1080,
      target: { y: 1200, height: 320 },
      startFrame: 10,
      brakeFrame: 40,
      settledFrame: 55,
      overshootPixels: 24,
    },
    55,
    30,
  );
  assert.equal(sb.settled, true);
  assert.equal(sb.exceedsRecommendedDuration, false);
  assert.ok(sb.offset >= 0 && sb.offset <= sb.maxScroll);

  // 4) safeRangeSec credential hard-clipping
  assert.equal(validateSafeRangeSec(undefined).ok, false);
  assert.equal(validateSafeRangeSec([-1, 5]).ok, false);
  assert.equal(validateSafeRangeSec([8, 4]).ok, false);
  assert.equal(validateSafeRangeSec([2, 20], 12).ok, false);

  const safeVid = resolveSafeVideoFrames({
    safeRangeSec: [4.2, 11.8],
    fps: 30,
    localFrame: 500, // intentionally overshoots safe window
    mediaDurationSec: 20,
  });
  assert.equal(safeVid.startFromFrame, 126);
  assert.equal(safeVid.endAtFrame, 354);
  assert.equal(safeVid.clampedSourceSec, 11.8, '超出 safeRangeSec 必须被钳位在终点秒，绝不泄露后续凭证帧');
  assert.equal(safeVid.reachedEnd, true);

  // 5) Pacing check warns on > 1.4s slow push-in
  const slowCheck = validateCaptureMotionPacing({
    fps: 30,
    keys: [
      { frame: 0, cx: 960, cy: 540, zoom: 1.0 },
      { frame: 75, cx: 960, cy: 540, zoom: 2.0 },
    ],
  });
  assert.equal(slowCheck.ok, false);
  assert.equal(slowCheck.warnings.length, 1);
});

test('P0-5 video-shotcraft-hud: DigitRoll 滚数/停读窗 + Caption 56px 主字幕与 22px 角标双模式', () => {
  const rollStart = computeDigitRollColumns({ value: '21,000', frame: 0, fontSizePx: 100 });
  assert.equal(rollStart.allSettled, false);
  assert.equal(rollStart.columns[2].isDigit, false); // comma

  const rollEnd = computeDigitRollColumns({ value: '21,000', frame: rollStart.settledFrame + 10, fontSizePx: 100 });
  assert.equal(rollEnd.allSettled, true);
  assert.equal(rollEnd.deltaBadgeOpacity, 1);

  assert.equal(checkMetricHoldBudget({ value: '21,000', totalDurationFrames: 90, fps: 30 }).ok, true);
  assert.equal(checkMetricHoldBudget({ value: '21,000', totalDurationFrames: 50, fps: 30 }).ok, false);

  const vSub = computeSafeSubtitleLayout({
    text: '先算清隐性流量账。',
    orientation: 'vertical',
    mode: 'subtitle',
    frame: 15,
    durationFrames: 90,
  });
  assert.equal(vSub.fontSizePx, 56);
  assert.equal(vSub.check.text, '先算清隐性流量账');
  assert.ok(vSub.bottomPx >= 380);
  assert.equal(vSub.opacity, 1);

  const lBadge = computeSafeSubtitleLayout({
    text: 'LIVE PRODUCT DEMO · VERIFIED',
    orientation: 'landscape',
    mode: 'badge',
    frame: 10,
    durationFrames: 60,
  });
  assert.equal(lBadge.fontSizePx, 22);
  assert.equal(lBadge.check.ok, true);

  assert.throws(() =>
    computeSafeSubtitleLayout({
      text: '这条竖屏主字幕字数故意超标超过十四个汉字限制',
      orientation: 'vertical',
      mode: 'subtitle',
      frame: 10,
      durationFrames: 60,
    }),
  );
});

test('P0-3 video-shotcraft-ink-press: 中性占位配置、自动时间线重排与 production 真实素材门禁', () => {
  const neutralCfg = JSON.parse(
    fs.readFileSync(path.join(ADAPTED_ROOT, 'video-shotcraft-ink-press/src/example-neutral-config.json'), 'utf8'),
  );
  const vNeutral = validateInkPressConfig(neutralCfg);
  assert.equal(vNeutral.ok, true, JSON.stringify(vNeutral.errors));
  assert.ok(vNeutral.warnings.length >= 1);

  const tlDefault = buildInkPressTimeline(neutralCfg);
  assert.equal(tlDefault.totalFrames, 1085);
  assert.deepEqual(tlDefault.flashCutFrames, [275, 465, 620, 775]);
  assert.equal(tlDefault.absoluteSfx.length, 0);

  // Shifting morning shot by +30f automatically shifts all downstream shots & flash cuts by +30f
  const shiftedCfg = { ...neutralCfg, shotDurations: { ...neutralCfg.shotDurations, morning: 250 } };
  const tlShifted = buildInkPressTimeline(shiftedCfg);
  assert.equal(tlShifted.totalFrames, 1115);
  assert.deepEqual(tlShifted.flashCutFrames, [305, 495, 650, 805]);

  // Accent parser supports inline CJK *word*
  assert.deepEqual(parseAccentSegments('核心流程，收进*同一块*工作台'), [
    { text: '核心流程，收进', accent: false },
    { text: '同一块', accent: true },
    { text: '工作台', accent: false },
  ]);

  // Production mode hard-blocks missing screenshots
  const badProd = validateInkPressConfig({ ...neutralCfg, mode: 'production' });
  assert.equal(badProd.ok, false);
  assert.ok(badProd.errors.some((e) => e.includes('mediaSlots.projectsFull')));

  // Leaked upstream brand name is rejected
  const leakedBrand = validateInkPressConfig({
    ...neutralCfg,
    brand: { ...neutralCfg.brand, name: 'AI Foundation Lab' },
  });
  assert.equal(leakedBrand.ok, false);

  // Over-length > 20 char landscape caption is rejected
  const longCap = validateInkPressConfig({
    ...neutralCfg,
    captions: [{ shotId: 'morning', offsetFrames: 10, durationFrames: 40, text: '这是一条明显超过二十个汉字上限的横屏宣传片字幕测试文本' }],
  });
  assert.equal(longCap.ok, false);
});

test('合规门禁: adapted/ 保留完整 Apache-2.0/MIT 许可与署名、零媒体/零软链/零私有路径/零受限字体', () => {
  const requiredByDir = {
    'muzhi-knowledge-pilot': ['LICENSE', 'NOTICE', 'SOURCE.md', 'README.md'],
    'muzhi-semantic-actions': ['LICENSE', 'NOTICE', 'SOURCE.md', 'README.md'],
    'shotcraft-x-muzhi-capture': ['LICENSE-APACHE-2.0', 'LICENSE-MIT', 'NOTICE', 'SOURCE.md', 'README.md'],
    'video-shotcraft-hud': ['LICENSE', 'NOTICE', 'SOURCE.md', 'README.md'],
    'video-shotcraft-ink-press': ['LICENSE', 'NOTICE', 'SOURCE.md', 'README.md'],
    'video-shotcraft-3d': ['LICENSE', 'NOTICE', 'SOURCE.md', 'README.md'],
  };
  for (const [dir, files] of Object.entries(requiredByDir)) {
    for (const f of files) {
      assert.ok(fs.existsSync(path.join(ADAPTED_ROOT, dir, f)), `缺少必需文件 adapted/${dir}/${f}`);
    }
  }

  // Apache-2.0 derived candidates MUST NOT be relicensed as MIT
  for (const licPath of [
    'shotcraft-x-muzhi-capture/LICENSE-APACHE-2.0',
    'video-shotcraft-hud/LICENSE',
    'video-shotcraft-ink-press/LICENSE',
    'video-shotcraft-3d/LICENSE',
  ]) {
    const txt = fs.readFileSync(path.join(ADAPTED_ROOT, licPath), 'utf8');
    assert.match(txt, /Apache License/);
    assert.match(txt, /Copyright 2026 Wei Yihao/);
  }

  const forbiddenExt = /\.(png|jpe?g|webp|gif|svg|mp4|mov|mp3|wav|ttf|otf|woff2?|zip)$/i;
  const privRe = new RegExp(['/Us', 'ers/[A-Za-z0-9._-]+', '|', 'C:\\\\Us', 'ers\\\\[A-Za-z0-9._-]+'].join(''), 'i');
  const secretRe = new RegExp(['s', 'k-[A-Za-z0-9]{20,}', '|', 'gh', 'p_[A-Za-z0-9]{20,}'].join(''));

  function walk(dir) {
    for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
      assert.notEqual(ent.name, 'node_modules');
      const full = path.join(dir, ent.name);
      const st = fs.lstatSync(full);
      assert.equal(st.isSymbolicLink(), false, `发现软链：${full}`);
      if (st.isDirectory()) {
        walk(full);
      } else {
        assert.equal(forbiddenExt.test(ent.name), false, `禁止媒体/字体扩展名：${full}`);
        const buf = fs.readFileSync(full);
        assert.equal(buf.includes(0), false, `禁止二进制文件：${full}`);
        const text = new TextDecoder('utf-8', { fatal: true }).decode(buf);
        const rel = path.relative(ADAPTED_ROOT, full);
        assert.equal(privRe.test(text), false, `命中私有绝对路径：${rel}`);
        assert.equal(secretRe.test(text), false, `命中密钥模式：${rel}`);
      }
    }
  }
  walk(ADAPTED_ROOT);
});

test('W377 P2 一致性门禁: 源码注释、NOTICE、3D 句柄清理、暗色外框覆盖、catalog/summary/文档与 30/30 SHA-256 对齐', () => {
  const LIB_ROOT = path.resolve(ADAPTED_ROOT, '..');

  // 1) CountParticleFillStage.tsx 文件头为格式校验口径
  const countSrc = fs.readFileSync(path.join(ADAPTED_ROOT, 'muzhi-semantic-actions/src/CountParticleFillStage.tsx'), 'utf8');
  assert.doesNotMatch(countSrc, /measured-source SHA-256 verification/i);
  assert.match(countSrc, /format check only/i);

  // 2) muzhi-semantic-actions/NOTICE 涵盖全部 4 个原语
  const muzhiNotice = fs.readFileSync(path.join(ADAPTED_ROOT, 'muzhi-semantic-actions/NOTICE'), 'utf8');
  for (const sym of ['RowCanvasTransfer', 'FocusHandoff', 'PolarContourMorph', 'CountParticleFill']) {
    assert.ok(muzhiNotice.includes(sym), `NOTICE 缺少 ${sym}`);
  }

  // 3) ListToCanvasFlow.tsx 含作用域 SVG <rect> 暗色外框覆盖
  const listSrc = fs.readFileSync(path.join(ADAPTED_ROOT, 'muzhi-semantic-actions/src/ListToCanvasFlow.tsx'), 'utf8');
  assert.match(listSrc, /g\[data-object-id\]\s*>\s*rect/);

  // 4) DeskCardStage3D.tsx 与 SOURCE.md 使用 new Image() 且含卸载/换图句柄清理，不含旧 THREE.TextureLoader
  const stage3dSrc = fs.readFileSync(path.join(ADAPTED_ROOT, 'video-shotcraft-3d/src/DeskCardStage3D.tsx'), 'utf8');
  const stage3dSourceMd = fs.readFileSync(path.join(ADAPTED_ROOT, 'video-shotcraft-3d/SOURCE.md'), 'utf8');
  assert.doesNotMatch(stage3dSrc, /THREE\.TextureLoader/);
  assert.doesNotMatch(stage3dSourceMd, /THREE\.TextureLoader/);
  assert.match(stage3dSrc, /new Image\(\)/);
  assert.match(stage3dSrc, /releaseHandle\(entry\)/);
  assert.match(stage3dSrc, /releaseHandle\(entryToRelease\)/);
  assert.match(stage3dSourceMd, /new Image\(\)/);

  // 5) catalog.json 与 summary.json 计数 12/0、P0-3 口径、10 条 adaptation-required supersededBy 及全部 SHA-256 校验
  const catalog = JSON.parse(fs.readFileSync(path.join(LIB_ROOT, 'catalog.json'), 'utf8'));
  const summary = JSON.parse(fs.readFileSync(path.join(LIB_ROOT, '_inventory/summary.json'), 'utf8'));
  assert.equal(catalog.sources.adapted.renderVerifiedComponentsCount, 12);
  assert.equal(catalog.sources.adapted.placeholderRenderVerifiedComponentsCount, 0);
  assert.ok(
    catalog.sources.adapted.candidatesCompleted.some((x) => /P0-3.*production\+placeholder/i.test(x)),
    'catalog P0-3 标签应标为 production+placeholder',
  );
  assert.equal(summary.totalsBySource['adapted-library-components'].renderVerifiedComponents, 12);
  assert.equal(summary.totalsBySource['adapted-library-components'].placeholderRenderVerifiedComponents, 0);

  const byId = new Map(catalog.components.map((c) => [c.id, c]));
  const adaptReq = catalog.components.filter((c) => c.readiness === 'adaptation-required');
  assert.equal(adaptReq.length, 10);
  for (const c of adaptReq) {
    assert.ok(typeof c.supersededBy === 'string' && c.supersededBy.startsWith('adapted-'), `${c.id} 缺少 supersededBy`);
    assert.equal(byId.get(c.supersededBy)?.readiness, 'ready-render-verified', `${c.id} 指向的替代项须为 ready-render-verified`);
    assert.ok(typeof c.readinessNote === 'string' && c.readinessNote.includes(c.supersededBy));
  }

  let shaCount = 0;
  for (const c of catalog.components) {
    if (c.sha256 && c.sourcePath) {
      shaCount += 1;
      const diskSha = crypto.createHash('sha256').update(fs.readFileSync(path.join(LIB_ROOT, c.sourcePath))).digest('hex');
      assert.equal(c.sha256, diskSha, `${c.id} sha256 与磁盘文件不一致`);
    }
  }
  assert.equal(shaCount, 34);

  // 6) INVENTORY.md 与 adapted/VERIFICATION.md 口径对齐
  const invMd = fs.readFileSync(path.join(LIB_ROOT, 'INVENTORY.md'), 'utf8');
  assert.doesNotMatch(invMd, /生产模式待业务实采/);
  assert.match(invMd, /2026-12-16-InkPress生产验证/);

  const verMd = fs.readFileSync(path.join(ADAPTED_ROOT, 'VERIFICATION.md'), 'utf8');
  assert.match(verMd, /2026-12-16-组件库真实渲染验证/);
  assert.match(verMd, /2026-12-16-InkPress生产验证/);
  assert.match(verMd, /tick.*未用|5 种入片/);
});
