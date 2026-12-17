import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  COMPONENT_THEMES,
  DEFAULT_SAFE_BOXES,
  resolveAspectSafeBox,
  resolveComponentTheme,
} from '../src/tokens.ts';
import {
  computeBigNumberState,
  computeCardWallLayout,
  computeNodeConvergeGeometry,
  resolveCardWallImageSource,
  resolveCardWallSlotRenderMode,
  resolveStepPillState,
} from '../src/flow-math.ts';

const PKG_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const LIB_ROOT = path.resolve(PKG_ROOT, '..', '..');

const EXPECTED_IDS = [
  'original-p1-card-wall-backdrop',
  'original-p1-node-converge-flow',
  'original-p1-big-number-highlight',
  'original-p1-step-pill-progress',
];

const VALID_ROLES = new Set(['segment-scene', 'transition', 'sequence-grammar']);
const VALID_BEATS = new Set([
  'pain_hook',
  'status_quo_cost',
  'alternatives_fail',
  'capability_turn',
  'live_proof',
  'why_this_differentiator',
  'cta',
]);
const VALID_ROLLS = new Set(['a_roll_anchor', 'a_roll_overlay', 'b_roll_proof', 'ab_bridge']);
const VALID_PIPS = new Set(['allow_corner', 'force_hidden_dense']);
const VALID_DEDUPS = new Set(['unique-structure', 'repeatable-carrier']);

test('tokens: 4 套皮肤齐备、无受限商业字体、9:16 与 16:9 安全区合规', () => {
  const skinIds = Object.keys(COMPONENT_THEMES).sort();
  assert.deepEqual(skinIds, [
    'alert-ledger',
    'clean-product-glass',
    'obsidian-terminal',
    'warm-editorial',
  ]);
  for (const id of skinIds) {
    const t = resolveComponentTheme(id);
    const fonts = `${t.fontDisplay} ${t.fontBody} ${t.fontMono}`;
    assert.equal(/MiSans|RuiZi|Alimama|PingFang Bold Commercial/i.test(fonts), false);
  }
  assert.equal(DEFAULT_SAFE_BOXES['9:16'].x, 116);
  assert.equal(DEFAULT_SAFE_BOXES['9:16'].width, 808);
  assert.ok(DEFAULT_SAFE_BOXES['9:16'].y >= 130);
  assert.ok(DEFAULT_SAFE_BOXES['16:9'].y >= 56);
  assert.equal(resolveAspectSafeBox('16:9').canvasWidth, 1920);
});

test('CardWallBackdrop math: 支持列数/方向/速度配置与 freezeAtFrame 零运动锁定', () => {
  const p0 = computeCardWallLayout({
    frame: 0,
    aspect: '9:16',
    columns: 4,
    speedPxPerFrame: 1.5,
    direction: 'alternating',
    slotsCount: 6,
  });
  const p40 = computeCardWallLayout({
    frame: 40,
    aspect: '9:16',
    columns: 4,
    speedPxPerFrame: 1.5,
    direction: 'alternating',
    slotsCount: 6,
  });
  assert.equal(p0.columnsCount, 4);
  assert.ok(p40.columns[0].translateY < p0.columns[0].translateY, '偶数列向上漂移');
  assert.ok(p40.columns[1].translateY > p0.columns[1].translateY, '奇数列向下漂移');

  const fA = computeCardWallLayout({
    frame: 120,
    freezeAtFrame: 90,
    slotsCount: 6,
  });
  const fB = computeCardWallLayout({
    frame: 180,
    freezeAtFrame: 90,
    slotsCount: 6,
  });
  assert.deepEqual(fA, fB, 'freezeAtFrame 之后所有帧布局与位移必须 100% 恒等');
});

test('CardWallBackdrop 离线图片源守卫与 renderContent 分支优先（彻底拒绝远程 http(s) 与全部 data:image/svg+xml）', () => {
  const b64SvgRemote = Buffer.from(
    '<svg xmlns="http://www.w3.org/2000/svg"><image href="https://evil.example/x.png"/></svg>',
    'utf8',
  ).toString('base64');
  const b64SvgClean = Buffer.from(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><rect width="10" height="10"/></svg>',
    'utf8',
  ).toString('base64');

  const rejected = [
    // 远程与协议相对 URL
    ['https://', 'example.com/a.png'].join(''),
    ['http://', '127.0.0.1/a.png'].join(''),
    ['HTTPS://', 'cdn.example.org/pic.webp'].join(''),
    '//cdn.example.org/proto-relative.png',
    'ht\ttps://example.com/ctrl.png',
    // W451 六类 SVG 绕过向量（全部拒止）
    'data:image/svg+xml,<svg><image href="//evil.example/x.png"/></svg>',
    'data:image/svg+xml,<svg><image href="&#104;ttps://evil.example/x.png"/></svg>',
    'data:image/svg+xml,<svg><image href="\\2f\\2fevil.example/x.png"/></svg>',
    'data:image/svg+xml,<svg><image href="%2f%2fevil.example/x.png"/></svg>',
    `data:image/svg+xml;base64,${b64SvgRemote}`,
    'data:IMAGE/SVG+XML,<svg><image href="//evil.example/x.png"/></svg>',
    // 标准 xmlns SVG 与伪装为 PNG 的 SVG 载荷同样彻底拒止（矢量卡片统一走 renderContent）
    'data:image/svg+xml,<svg xmlns="http://www.w3.org/2000/svg"><rect width="8" height="8"/></svg>',
    `data:image/svg+xml;base64,${b64SvgClean}`,
    `data:image/png;base64,${b64SvgRemote}`,
    'data:image/png,not-base64',
    'data:image/png;base64,!!!invalid!!!',
    // 远端 blob、危险 scheme、路径穿越与系统绝对路径
    ['blob:https://', 'evil.example/1234-5678'].join(''),
    'file:///etc/passwd',
    'javascript:alert(1)',
    'data:text/html,<script>alert(1)</script>',
    '../secret/leak.png',
    'posters\\win-backslash.png',
    ['/Us', 'ers/demo/pic.png'].join(''),
    'C:\\temp\\pic.png',
    '',
    '   ',
  ];
  for (const bad of rejected) {
    assert.throws(() => resolveCardWallImageSource(bad), `必须拦截非法/远程/SVG 图片源: ${bad}`);
  }
  assert.throws(
    () => resolveCardWallImageSource(`data:image/svg+xml;base64,${b64SvgRemote}`),
    /forbids data:image\/svg\+xml/,
  );

  // 合法本地 staticFile 路径
  assert.deepEqual(resolveCardWallImageSource('posters/slide-01.png'), {
    kind: 'static-file',
    normalized: 'posters/slide-01.png',
  });
  assert.deepEqual(resolveCardWallImageSource('/posters/slide-02.png'), {
    kind: 'static-file',
    normalized: 'posters/slide-02.png',
  });

  // 合法位图 base64 data:image/*（覆盖 PNG / JPEG / GIF / WebP / AVIF 魔数头与 brand 正例）
  const dataPng =
    'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP89+/ffwAI+wP4v5mH2gAAAABJRU5ErkJggg==';
  const dataJpeg = `data:image/jpeg;base64,${Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01]).toString('base64')}`;
  const dataGif = `data:image/gif;base64,${Buffer.from('GIF89a\x01\x00\x01\x00\x00\x00\x00;', 'binary').toString('base64')}`;
  const dataWebp = `data:image/webp;base64,${Buffer.from('RIFF\x1a\x00\x00\x00WEBPVP8 ', 'binary').toString('base64')}`;
  const makeFtypAvif = (boxSize, majorBrand, compatBrands = [], extraTrailing = '') => {
    const buf = Buffer.alloc(16 + compatBrands.length * 4 + extraTrailing.length);
    buf.writeUInt32BE(boxSize, 0);
    buf.write('ftyp', 4, 4, 'ascii');
    buf.write(majorBrand, 8, 4, 'ascii');
    buf.writeUInt32BE(0, 12);
    compatBrands.forEach((b, i) => buf.write(b, 16 + i * 4, 4, 'ascii'));
    if (extraTrailing) buf.write(extraTrailing, 16 + compatBrands.length * 4, 'ascii');
    return `data:image/avif;base64,${buf.toString('base64')}`;
  };
  const dataAvifMajor = makeFtypAvif(24, 'avif', ['mif1', 'miaf']);
  const dataAvifSeq = makeFtypAvif(20, 'avis', ['avif']);
  const dataAvifMif1Compat = makeFtypAvif(24, 'mif1', ['miaf', 'avif']);
  for (const validData of [
    dataPng,
    dataJpeg,
    dataGif,
    dataWebp,
    dataAvifMajor,
    dataAvifSeq,
    dataAvifMif1Compat,
  ]) {
    assert.deepEqual(resolveCardWallImageSource(validData), {
      kind: 'data-image',
      normalized: validData,
    });
  }

  // AVIF 伪造 brand / 非 AVIF ISO-BMFF 容器 / 截断与越界 box 负例（全部必须拒绝）
  const forgedAvifCases = [
    makeFtypAvif(20, 'isom', ['iso2']),
    makeFtypAvif(20, 'mp42', ['isom']),
    makeFtypAvif(20, 'XXXX', ['avif']),
    makeFtypAvif(24, 'mif1', ['miaf', 'heic']),
    makeFtypAvif(12, 'avif', []), // boxSize < 16 非法
    makeFtypAvif(20, 'mif1', ['miaf'], 'avif'), // 'avif' 位于 ftyp boxSize 边界之外
    `data:image/avif;base64,${Buffer.from('\x00\x00\x00\x14ftypavif', 'binary').toString('base64')}`, // 仅 12B 截断头
    `data:image/avif;base64,${b64SvgRemote}`,
  ];
  for (const badAvif of forgedAvifCases) {
    assert.throws(
      () => resolveCardWallImageSource(badAvif),
      /magic-byte header verification/,
      `必须拦截伪造/非法 AVIF brand: ${badAvif.slice(0, 64)}`,
    );
  }

  // 合法本机源 blob: URI
  assert.deepEqual(resolveCardWallImageSource('blob:http://localhost:3000/1234-5678'), {
    kind: 'blob',
    normalized: 'blob:http://localhost:3000/1234-5678',
  });
  assert.deepEqual(resolveCardWallImageSource('blob:null/abcd-ef01'), {
    kind: 'blob',
    normalized: 'blob:null/abcd-ef01',
  });

  // renderContent 分支优先于 src；无 renderContent 且有 src 走 local-image；两者皆无走 neutral-wireframe
  const customMode = resolveCardWallSlotRenderMode({
    src: ['https://', 'ignored-when-custom-render.example/x.png'].join(''),
    renderContent: () => null,
  });
  assert.equal(customMode.mode, 'custom-render');

  const localImgMode = resolveCardWallSlotRenderMode({ src: dataPng });
  assert.equal(localImgMode.mode, 'local-image');
  assert.equal(localImgMode.image?.kind, 'data-image');

  const wireMode = resolveCardWallSlotRenderMode({});
  assert.equal(wireMode.mode, 'neutral-wireframe');

  assert.throws(
    () => resolveCardWallSlotRenderMode({ src: ['https://', 'remote.example/a.png'].join('') }),
    /forbids remote http\(s\)/,
  );
  assert.throws(
    () => resolveCardWallSlotRenderMode({ src: `data:image/svg+xml;base64,${b64SvgRemote}` }),
    /forbids data:image\/svg\+xml/,
  );

  // 源码层确认 CardWallBackdrop.tsx 真实接入 resolveCardWallImageSource 且不含远程 https? 放行正则
  const tsxSrc = fs.readFileSync(path.join(PKG_ROOT, 'src', 'CardWallBackdrop.tsx'), 'utf8');
  assert.ok(tsxSrc.includes('resolveCardWallImageSource'));
  assert.ok(tsxSrc.includes('resolveCardWallSlotRenderMode'));
  assert.equal(/https\?:/.test(tsxSrc), false, 'CardWallBackdrop.tsx 不得保留 https?: 放行分支');
});

test('NodeConvergeFlow math: 全量覆盖 2–8 节点与自定义 stageWidth/stageHeight，无越界重叠且非法参数抛错', () => {
  assert.throws(
    () => computeNodeConvergeGeometry({ frame: 10, nodes: [{ id: 'only1', label: '单节点' }] }),
    /2 to 8/,
  );
  const nine = Array.from({ length: 9 }, (_, i) => ({ id: `n${i}`, label: `节点${i}` }));
  assert.throws(() => computeNodeConvergeGeometry({ frame: 10, nodes: nine }), /2 to 8/);
  const two = [
    { id: 'n1', label: '节点1' },
    { id: 'n2', label: '节点2' },
  ];
  assert.throws(() => computeNodeConvergeGeometry({ frame: 10, nodes: two, stageWidth: 300 }), /stageWidth/);
  assert.throws(() => computeNodeConvergeGeometry({ frame: 10, nodes: two, stageHeight: 100 }), /stageHeight/);

  for (const aspect of ['9:16', '16:9']) {
    for (const count of [2, 3, 4, 5, 6, 7, 8]) {
      const nodes = Array.from({ length: count }, (_, i) => ({
        id: `svc-${i + 1}`,
        label: `服务节点 ${i + 1}`,
      }));
      const plan = computeNodeConvergeGeometry({
        frame: 80,
        nodes,
        aspect,
        startFrame: 0,
        staggerFrames: 5,
        lineDurationFrames: 18,
      });
      assert.equal(plan.nodes.length, count);
      assert.equal(plan.hub.isLocked, true);
      for (const nd of plan.nodes) {
        assert.ok(nd.x >= 0 && nd.x + nd.width <= plan.stageWidth, '节点横向不越界');
        assert.ok(nd.y >= 0 && nd.y + nd.height <= plan.stageHeight, '节点纵向不越界');
        if (nd.side === 'left') {
          assert.ok(nd.x + nd.width < plan.hub.x, '左列节点与中枢不重叠');
        } else {
          assert.ok(nd.x > plan.hub.x + plan.hub.width, '右列节点与中枢不重叠');
        }
        assert.match(nd.bezierPath, /^M \d+ \d+ C /);
      }
    }
  }

  // 非默认紧凑/宽幅 stageWidth & stageHeight（内嵌卡片场景）
  for (const [sw, sh, cnt] of [
    [600, 220, 8],
    [720, 260, 2],
    [1400, 520, 7],
  ]) {
    const nodes = Array.from({ length: cnt }, (_, i) => ({ id: `c-${i}`, label: `源${i}` }));
    const plan = computeNodeConvergeGeometry({ frame: 120, nodes, stageWidth: sw, stageHeight: sh });
    assert.equal(plan.stageWidth, sw);
    assert.equal(plan.stageHeight, sh);
    for (const nd of plan.nodes) {
      assert.ok(nd.x >= 0 && nd.x + nd.width <= sw);
      assert.ok(nd.y >= 0 && nd.y + nd.height <= sh);
      if (nd.side === 'left') assert.ok(nd.x + nd.width < plan.hub.x);
      else assert.ok(nd.x > plan.hub.x + plan.hub.width);
    }
  }
});

test('BigNumberHighlight math: 计数插值、小数精度、前后缀、盖章与非法数值拦截', () => {
  assert.throws(() => computeBigNumberState({ frame: 0, value: Number.NaN }), /finite numeric value/);
  assert.throws(() => computeBigNumberState({ frame: 0, value: Number.POSITIVE_INFINITY }), /finite numeric value/);
  assert.throws(() => computeBigNumberState({ frame: 0, value: 10, fromValue: Number.NaN }), /finite numeric fromValue/);
  assert.throws(() => computeBigNumberState({ frame: 0, value: 10, fromValue: Number.NEGATIVE_INFINITY }), /finite numeric fromValue/);
  assert.throws(() => computeBigNumberState({ frame: 0, value: 10, rollDurationFrames: Number.NaN }), /finite rollDurationFrames/);

  const sStart = computeBigNumberState({
    frame: 10,
    startFrame: 10,
    fromValue: 6,
    value: 24,
    rollDurationFrames: 30,
  });
  assert.equal(sStart.numericValue, 6);
  assert.equal(sStart.isStamped, false);

  const sDone = computeBigNumberState({
    frame: 45,
    startFrame: 10,
    fromValue: 6,
    value: 24,
    rollDurationFrames: 30,
  });
  assert.equal(sDone.formattedValue, '24');
  assert.equal(sDone.isStamped, true);

  const sPct = computeBigNumberState({
    frame: 50,
    startFrame: 0,
    fromValue: 70,
    value: 99.4,
    decimals: 1,
    suffix: '%',
    rollDurationFrames: 20,
  });
  assert.equal(sPct.formattedValue, '99.4%');
});

test('StepPillProgress math: 离散帧推进、9:16 6 步安全区紧凑布局与非法参数拦截', () => {
  const steps = [
    { id: 'a', label: '采集', startFrame: 0 },
    { id: 'b', label: '汇流', startFrame: 60 },
    { id: 'c', label: '收敛', startFrame: 120 },
  ];
  const r1 = resolveStepPillState({ steps, frame: 30, aspect: '9:16' });
  assert.equal(r1.activeIndex, 0);
  assert.equal(r1.layout.density, 'regular');
  assert.deepEqual(r1.items.map((i) => i.state), ['active', 'upcoming', 'upcoming']);

  const r3 = resolveStepPillState({ steps, frame: 140, aspect: '9:16' });
  assert.equal(r3.activeIndex, 2);
  assert.deepEqual(r3.items.map((i) => i.state), ['done', 'done', 'active']);

  // 6 步极限布局（9:16 安全区 808px 宽度内自动切换 dense 紧凑档，严守 20:9 安全区）
  const sixSteps = [
    { id: 's1', label: '采集', startFrame: 0 },
    { id: 's2', label: '清洗', startFrame: 20 },
    { id: 's3', label: '对齐', startFrame: 40 },
    { id: 's4', label: '汇流', startFrame: 60 },
    { id: 's5', label: '验真', startFrame: 80 },
    { id: 's6', label: '收束', startFrame: 100 },
  ];
  const r6 = resolveStepPillState({ steps: sixSteps, frame: 85, aspect: '9:16' });
  assert.equal(r6.items.length, 6);
  assert.equal(r6.activeIndex, 4);
  assert.equal(r6.layout.density, 'dense');
  assert.ok(r6.safeBox.x >= 104 && r6.safeBox.x + r6.safeBox.width <= 936);
  assert.ok(r6.safeBox.y >= 130);
  assert.ok(r6.layout.estimatedPillWidthPx >= 95, `6 步单胶囊预算宽过窄: ${r6.layout.estimatedPillWidthPx}`);

  // 非法参数边界
  assert.throws(() => resolveStepPillState({ steps: [{ id: 'only1', label: '单步' }], frame: 0 }), /2 to 6/);
  assert.throws(
    () => resolveStepPillState({ steps: [...sixSteps, { id: 's7', label: '超限' }], frame: 0 }),
    /2 to 6/,
  );
  assert.throws(
    () => resolveStepPillState({ steps: [{ id: 'a', label: '  ' }, { id: 'b', label: '二' }], frame: 0 }),
    /non-empty string/,
  );
  assert.throws(
    () => resolveStepPillState({ steps, frame: 0, aspect: '9:16', safeBox: { y: 20 } }),
    /safe-zone violation/,
  );
  assert.throws(
    () => resolveStepPillState({ steps, frame: 0, aspect: '16:9', safeBox: { y: 30 } }),
    /safe-zone violation/,
  );
  assert.throws(
    () => resolveStepPillState({ steps, frame: 0, aspect: '9:16', safeBox: { x: 50, width: 900 } }),
    /20:9 safe-zone violation/,
  );
  assert.throws(
    () => resolveStepPillState({ steps, activeStepIndex: Number.NaN, aspect: '9:16' }),
    /finite number/,
  );
});

test('official catalog & hygiene: 4 条 MIT 组件契约、SHA-256、零二进制、零私有路径与零业务词', () => {
  assert.ok(fs.existsSync(path.join(PKG_ROOT, 'LICENSE')));
  const licText = fs.readFileSync(path.join(PKG_ROOT, 'LICENSE'), 'utf8');
  assert.match(licText, /MIT License/);
  assert.match(licText, /Copyright \(c\) 2026 OldBulls/);

  const catPath = path.join(LIB_ROOT, 'catalog.json');
  const cat = JSON.parse(fs.readFileSync(catPath, 'utf8'));
  const byId = new Map(cat.components.map((c) => [c.id, c]));

  for (const id of EXPECTED_IDS) {
    const c = byId.get(id);
    assert.ok(c, `官方 catalog.json 缺少组件 ${id}`);
    assert.equal(c.license, 'MIT');
    assert.equal(c.provenance?.attribution, 'Copyright (c) 2026 OldBulls');
    assert.equal(c.provenance?.containsThirdPartyMedia, false);
    assert.equal(
      c.readiness,
      'ready-render-verified',
      `${id} 经 W453 独立审计转正后 readiness 须为 ready-render-verified，实际=${c.readiness}`,
    );
    assert.equal(c.verification?.independentAuditStatus, 'passed');
    assert.match(String(c.verification?.independentAuditNote || ''), /W453/);
    assert.equal(
      /W451|W452/.test(String(c.verification?.independentAuditNote || '')),
      false,
      `${id} independentAuditNote 不得将返修轮次 W451/W452 记为通过`,
    );
    assert.ok(typeof c.sourcePath === 'string' && c.sourcePath.startsWith('original/neo-editorial-flow/src/'));
    const diskPath = path.join(LIB_ROOT, c.sourcePath);
    assert.ok(fs.existsSync(diskPath), `缺失源码文件 ${c.sourcePath}`);
    const diskSha = crypto.createHash('sha256').update(fs.readFileSync(diskPath)).digest('hex');
    assert.equal(c.sha256, diskSha, `${id} sha256 与磁盘文件不一致`);

    const rp = c.recommendProfile;
    assert.ok(rp && typeof rp === 'object');
    assert.equal(Object.keys(rp).length, 10, `${id} recommendProfile 须精确包含 10 键`);
    assert.ok(VALID_ROLES.has(rp.componentRole), `${id} 非法 componentRole=${rp.componentRole}`);
    assert.ok(rp.durationSec.min >= 0.5 && rp.durationSec.min <= rp.durationSec.typical && rp.durationSec.typical <= rp.durationSec.max && rp.durationSec.max <= 30.0);
    assert.ok(rp.supportedBeats.every((b) => VALID_BEATS.has(b)), `${id} 含非法 supportedBeats`);
    assert.ok(rp.rollCompatibility.every((r) => VALID_ROLLS.has(r)), `${id} 含非法 rollCompatibility`);
    assert.ok(VALID_PIPS.has(rp.hostPipPolicy), `${id} 非法 hostPipPolicy=${rp.hostPipPolicy}`);
    assert.ok(VALID_DEDUPS.has(rp.dedupScope), `${id} 非法 dedupScope=${rp.dedupScope}`);
    if (id === 'original-p1-card-wall-backdrop') {
      assert.equal(rp.engineRequirements.requires3dPerspective, true);
      assert.deepEqual(rp.engineRequirements.engines, ['remotion']);
      assert.equal(rp.hostPipPolicy, 'force_hidden_dense');
    }
  }

  // 共享安全依赖 helper（flow-math.ts / tokens.ts）纳入官方 catalog.json SHA-256 完整性校验
  const helperMap = cat.sources?.['original-neo-editorial-flow']?.sharedHelperSha256;
  assert.ok(helperMap && typeof helperMap === 'object', 'catalog.sources["original-neo-editorial-flow"] 缺少 sharedHelperSha256');
  for (const helperRel of [
    'original/neo-editorial-flow/src/flow-math.ts',
    'original/neo-editorial-flow/src/tokens.ts',
  ]) {
    const pinnedHex = helperMap[helperRel];
    assert.match(String(pinnedHex || ''), /^[a-f0-9]{64}$/, `缺失合法 64 位 helper SHA-256: ${helperRel}`);
    const helperDiskSha = crypto.createHash('sha256').update(fs.readFileSync(path.join(LIB_ROOT, helperRel))).digest('hex');
    assert.equal(pinnedHex, helperDiskSha, `共享 helper 磁盘 SHA-256 失配: ${helperRel}`);
  }

  const forbiddenExt = /\.(png|jpe?g|webp|gif|svg|mp4|mov|mp3|wav|ttf|otf|woff2?|zip)$/i;
  const privRe = new RegExp(['/Us', 'ers/[A-Za-z0-9._-]+', '|', 'C:\\\\Us', 'ers\\\\[A-Za-z0-9._-]+'].join(''), 'i');
  const bizRe = new RegExp(
    [['XP', 'AN'].join(''), ['pan_', 'hub'].join(''), ['zai', 'huilou'].join('')].join('|'),
    'i',
  );

  let fileCount = 0;
  function walk(dir) {
    for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
      assert.notEqual(ent.name, 'node_modules');
      assert.notEqual(ent.name, 'renders');
      const full = path.join(dir, ent.name);
      const st = fs.lstatSync(full);
      assert.equal(st.isSymbolicLink(), false, `禁止软链：${full}`);
      if (st.isDirectory()) {
        walk(full);
      } else {
        fileCount += 1;
        assert.equal(forbiddenExt.test(ent.name), false, `禁止媒体/字体文件：${full}`);
        const buf = fs.readFileSync(full);
        assert.equal(buf.includes(0), false, `禁止二进制文件：${full}`);
        const text = new TextDecoder('utf-8', { fatal: true }).decode(buf);
        const rel = path.relative(PKG_ROOT, full);
        assert.equal(privRe.test(text), false, `命中私有绝对路径：${rel}`);
        assert.equal(bizRe.test(text), false, `命中禁用业务词：${rel}`);
      }
    }
  }
  walk(PKG_ROOT);
  assert.equal(fileCount, 12, `original/neo-editorial-flow 应精确包含 12 个纯文本文件，实际 ${fileCount}`);
});
