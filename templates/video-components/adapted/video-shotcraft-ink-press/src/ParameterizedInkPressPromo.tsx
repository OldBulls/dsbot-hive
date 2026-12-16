/**
 * Derived from vendor/video-shotcraft/template/src/aifl/Main.tsx & PaperTitleCard.tsx.
 * Original License: Apache-2.0 — Copyright 2026 Wei Yihao.
 * Modified 2026-12-16 by OldBulls under Apache-2.0 (NOT relicensed to MIT):
 * - Drives all 10 Ink Press energy-arc shots from parameterized InkPressPromoConfig;
 * - Replaces English captions with SafeSubtitleBar (landscape <= 20-char single-line guard);
 * - Renders NeutralPlaceholderStage in placeholder mode (zero fabricated product screenshots),
 *   or loads real user-supplied staticFile screenshots in production mode;
 * - Supports optional SFX & BGM dual-version output (disabled by default until legal audio supplied).
 */

import React from 'react';
import { AbsoluteFill, Audio, Img, Sequence, staticFile, useCurrentFrame, useVideoConfig } from 'remotion';
import { FlashCut } from '../../../vendor/video-shotcraft/assets/lib/FlashCut.tsx';
import { resolveSkinTokens, type SkinTokens } from '../../_shared/skins.ts';
import { clamp, easeOutCubic } from '../../_shared/safety.ts';
import { SafeSubtitleBar } from '../../video-shotcraft-hud/src/SafeSubtitleBar.tsx';
import {
  buildInkPressTimeline,
  parseAccentSegments,
  validateInkPressConfig,
  type InkPressPromoConfig,
  type InkPressTitleCardSpec,
} from './promo-config.ts';
import { NeutralPlaceholderStage } from './NeutralPlaceholderStage.tsx';

const TitleBreathCard: React.FC<{
  skin: SkinTokens;
  duration: number;
  spec: InkPressTitleCardSpec;
}> = ({ skin, duration, spec }) => {
  const frame = useCurrentFrame();
  const segments = parseAccentSegments(spec.text);
  const fadeOut = clamp((duration - frame) / 8, 0, 1);
  const underline = easeOutCubic(clamp((frame - 16) / 18, 0, 1));
  const subOpacity = clamp((frame - 10) / 12, 0, 1);

  return (
    <AbsoluteFill
      style={{
        backgroundColor: skin.canvasBg,
        justifyContent: 'center',
        alignItems: 'center',
        opacity: fadeOut,
        padding: '0 140px',
      }}
    >
      <div style={{ textAlign: 'center', maxWidth: 1520 }}>
        <div
          style={{
            fontFamily: skin.fontDisplay,
            fontSize: 96,
            fontWeight: 800,
            lineHeight: 1.2,
            color: skin.textPrimary,
          }}
        >
          {segments.map((seg, i) => {
            const delay = 4 + i * 4;
            const t = easeOutCubic(clamp((frame - delay) / 10, 0, 1));
            return (
              <span
                key={i}
                style={{
                  opacity: t,
                  color: seg.accent ? skin.accentPrimary : skin.textPrimary,
                  display: 'inline-block',
                  transform: `translateY(${(1 - t) * 18}px)`,
                }}
              >
                {seg.text}
              </span>
            );
          })}
        </div>

        <div
          style={{
            height: 6,
            width: 240,
            margin: '36px auto 0',
            borderRadius: 3,
            background: skin.accentPrimary,
            transform: `scaleX(${underline})`,
          }}
        />

        {spec.sub ? (
          <div
            style={{
              marginTop: 30,
              opacity: subOpacity,
              fontFamily: skin.fontMono,
              fontSize: 34,
              color: skin.textSecondary,
              display: 'flex',
              justifyContent: 'center',
              alignItems: 'baseline',
              gap: 12,
            }}
          >
            {spec.subDigits ? (
              <span style={{ color: skin.accentPrimary, fontWeight: 900, fontSize: 44 }}>{spec.subDigits}</span>
            ) : null}
            <span>{spec.sub}</span>
          </div>
        ) : null}
      </div>
    </AbsoluteFill>
  );
};

const ProductionScreenshotSlot: React.FC<{ src: string; skin: SkinTokens; altLabel: string; duration: number }> = ({
  src,
  skin,
  altLabel,
  duration,
}) => {
  const frame = useCurrentFrame();
  const zoom = 1 + 0.035 * clamp(frame / Math.max(1, duration), 0, 1);
  return (
    <AbsoluteFill style={{ backgroundColor: skin.canvasBg, overflow: 'hidden' }} data-production-slot={altLabel}>
      <Img
        src={staticFile(src)}
        style={{
          width: '100%',
          height: '100%',
          objectFit: 'cover',
          transform: `scale(${zoom})`,
          transformOrigin: 'center center',
        }}
      />
    </AbsoluteFill>
  );
};

export type InkPressLayoutData = {
  pageW?: number;
  viewportH?: number;
  hero?: { x: number; y: number; w: number; h: number };
};

const ProductionHeroShot: React.FC<{
  config: InkPressPromoConfig;
  skin: SkinTokens;
  duration: number;
  layout?: InkPressLayoutData;
}> = ({ config, skin, duration, layout }) => {
  const frame = useCurrentFrame();
  const { width, height } = useVideoConfig();
  const hero = layout?.hero;
  const sx = width / (layout?.pageW ?? width);
  const sy = height / (layout?.viewportH ?? height);
  const pop = clamp((frame - 46) / 36, 0, 1);
  const heroOpacity = clamp(pop * 1.6, 0, 1);
  const heroScale = 1 + (1 - easeOutCubic(pop)) * 0.16;
  const heroSrc = config.mediaSlots.heroCard4x;
  const baseSrc = config.mediaSlots.projectsFull!;

  return (
    <AbsoluteFill style={{ backgroundColor: skin.canvasBg, overflow: 'hidden' }} data-production-slot="morning">
      <Img src={staticFile(baseSrc)} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
      {hero && heroSrc ? (
        <div
          data-production-hero="true"
          style={{
            position: 'absolute',
            left: hero.x * sx,
            top: hero.y * sy,
            width: hero.w * sx,
            height: hero.h * sy,
            opacity: heroOpacity,
            transform: `scale(${heroScale})`,
            transformOrigin: 'center center',
            borderRadius: 24,
            overflow: 'hidden',
            boxShadow: skin.shadowElevation.floating,
          }}
        >
          <Img
            src={staticFile(heroSrc)}
            style={{ width: '100%', height: '100%', objectFit: 'cover' }}
          />
        </div>
      ) : null}
    </AbsoluteFill>
  );
};

const ProductionOutro: React.FC<{ config: InkPressPromoConfig; skin: SkinTokens }> = ({ config, skin }) => {
  const frame = useCurrentFrame();
  const appear = easeOutCubic(clamp((frame - 12) / 30, 0, 1));
  const heroSrc = config.mediaSlots.heroCard4x;
  const bgSrc = config.mediaSlots.projectsFull!;

  return (
    <AbsoluteFill style={{ backgroundColor: skin.canvasBg, overflow: 'hidden' }}>
      <Img
        src={staticFile(bgSrc)}
        style={{
          position: 'absolute',
          inset: 0,
          width: '100%',
          height: '100%',
          objectFit: 'cover',
          filter: 'blur(16px) saturate(0.85)',
          opacity: 0.14,
          transform: 'scale(1.06)',
        }}
      />
      <div
        style={{
          position: 'absolute',
          inset: 0,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          gap: 64,
          padding: '0 160px',
          opacity: appear,
          transform: `translateY(${(1 - appear) * 18}px)`,
        }}
      >
        {heroSrc ? (
          <Img
            src={staticFile(heroSrc)}
            style={{
              width: 330,
              height: 506,
              objectFit: 'cover',
              borderRadius: 24,
              boxShadow: skin.shadowElevation.floating,
            }}
          />
        ) : null}
        <div style={{ maxWidth: 900 }}>
          <div
            style={{
              fontFamily: skin.fontMono,
              fontSize: 26,
              letterSpacing: 4,
              color: skin.accentPrimary,
              marginBottom: 22,
            }}
          >
            {config.brand.kicker}
          </div>
          <div
            style={{
              fontFamily: skin.fontDisplay,
              fontSize: 92,
              fontWeight: 900,
              lineHeight: 1.1,
              color: skin.textPrimary,
            }}
          >
            {config.brand.name}
          </div>
          <div
            style={{
              width: 160,
              height: 6,
              borderRadius: 3,
              background: skin.accentPrimary,
              margin: '34px 0',
            }}
          />
          <div style={{ fontFamily: skin.fontBody, fontSize: 36, lineHeight: 1.5, color: skin.textSecondary }}>
            {config.brand.tagline}
          </div>
        </div>
      </div>
    </AbsoluteFill>
  );
};

export type ParameterizedInkPressPromoProps = {
  config: InkPressPromoConfig;
  /** Optional layout snapshot from the real captured pages, used for hero placement. */
  layout?: InkPressLayoutData;
};

export const ParameterizedInkPressPromo: React.FC<ParameterizedInkPressPromoProps> = ({ config, layout }) => {
  const check = validateInkPressConfig(config);
  if (!check.ok) {
    throw new Error(`InkPressConfigError: ${check.errors.join('；')}`);
  }

  const skin = resolveSkinTokens(config.skinId);
  const timeline = buildInkPressTimeline(config);
  const { shots } = timeline;
  const isProd = config.mode === 'production';

  return (
    <AbsoluteFill
      data-adapted-component="shotcraft-ink-press-parameterized"
      data-mode={config.mode}
      data-skin={skin.id}
      style={{ backgroundColor: skin.canvasBg }}
    >
      {/* Optional user-supplied SFX (disabled by default; zero upstream MP3 bundled) */}
      {timeline.absoluteSfx.map((s, idx) => (
        <Sequence key={`sfx-${idx}`} from={s.from} durationInFrames={s.duration}>
          <Audio src={staticFile(s.src)} volume={s.volume} />
        </Sequence>
      ))}

      {/* Optional user-supplied BGM for dual-version export (with/without BGM) */}
      {config.audio.bgmEnabled && config.audio.bgmSrc ? (
        <Audio src={staticFile(config.audio.bgmSrc)} volume={config.audio.bgmVolume ?? 0.2} />
      ) : null}

      {/* Shot 1: Brand Open + Hero Card Spotlight */}
      <Sequence from={shots.morning.from} durationInFrames={shots.morning.duration}>
        {isProd ? (
          <ProductionHeroShot config={config} skin={skin} duration={shots.morning.duration} layout={layout} />
        ) : (
          <NeutralPlaceholderStage
            skin={skin}
            shotId="morning"
            shotLabel="开场字标 + 总览全景聚光主角卡"
            requiredSlotKey="projectsFull + heroCard4x"
            brandName={`${config.brand.name} · ${config.brand.kicker}`}
            actionSummary="对应 vendor/video-shotcraft/template/src/aifl/live/SceneOpen.tsx（brand-ink-open + spotlight-hero-card，含 30f 字标停读与 4x 卡片特写）"
          />
        )}
      </Sequence>

      {/* Shot 2: Title Card 1 */}
      <Sequence from={shots.card1.from} durationInFrames={shots.card1.duration}>
        <TitleBreathCard skin={skin} duration={shots.card1.duration} spec={config.titleCards.card1} />
      </Sequence>

      {/* Shot 3: Card Deck Fly-In + Search & Filter */}
      <Sequence from={shots.table.from} durationInFrames={shots.table.duration}>
        {isProd ? (
          <ProductionScreenshotSlot
            src={config.mediaSlots.projectsFull!}
            skin={skin}
            altLabel="table"
            duration={shots.table.duration}
          />
        ) : (
          <NeutralPlaceholderStage
            skin={skin}
            shotId="table"
            shotLabel="发牌飞入网格 + 滚屏检索筛选"
            requiredSlotKey="projectsFull + layoutJson"
            actionSummary="对应 SceneFlyIn.tsx（deck-deal-flyin + type-and-filter，卡片按新 layout.json 坐标精准落入槽位）"
          />
        )}
      </Sequence>

      {/* Shot 4: Detail Page Row Embed */}
      <Sequence from={shots.macro.from} durationInFrames={shots.macro.duration}>
        {isProd ? (
          <ProductionScreenshotSlot
            src={config.mediaSlots.detailFull!}
            skin={skin}
            altLabel="macro"
            duration={shots.macro.duration}
          />
        ) : (
          <NeutralPlaceholderStage
            skin={skin}
            shotId="macro"
            shotLabel="详情页宏观特写 + 行元素逐条嵌入"
            requiredSlotKey="detailFull + layoutJson"
            actionSummary="对应 SceneDetail.tsx（row-embed，在真实详情页截图上逐条嵌入关键行）"
          />
        )}
      </Sequence>

      {/* Shot 5: Title Card 2 (with optional digits) */}
      <Sequence from={shots.card2.from} durationInFrames={shots.card2.duration}>
        <TitleBreathCard skin={skin} duration={shots.card2.duration} spec={config.titleCards.card2} />
      </Sequence>

      {/* Shot 6: List Stack Press */}
      <Sequence from={shots.chart.from} durationInFrames={shots.chart.duration}>
        {isProd ? (
          <ProductionScreenshotSlot
            src={config.mediaSlots.papersFull!}
            skin={skin}
            altLabel="chart"
            duration={shots.chart.duration}
          />
        ) : (
          <NeutralPlaceholderStage
            skin={skin}
            shotId="chart"
            shotLabel="列表堆叠压入 + 计数器落定"
            requiredSlotKey="papersFull + layoutJson"
            actionSummary="对应 ScenePapers.tsx（list-stack-press，队列卡逐张堆叠后定格计数）"
          />
        )}
      </Sequence>

      {/* Shot 7: Title Card 3 */}
      <Sequence from={shots.cardWbr.from} durationInFrames={shots.cardWbr.duration}>
        <TitleBreathCard skin={skin} duration={shots.cardWbr.duration} spec={config.titleCards.cardWbr} />
      </Sequence>

      {/* Shot 8: Document Typewriter Reveal */}
      <Sequence from={shots.wbr.from} durationInFrames={shots.wbr.duration}>
        {isProd ? (
          <ProductionScreenshotSlot
            src={config.mediaSlots.wbrFull!}
            skin={skin}
            altLabel="wbr"
            duration={shots.wbr.duration}
          />
        ) : (
          <NeutralPlaceholderStage
            skin={skin}
            shotId="wbr"
            shotLabel="文档打字机揭示 + 侧栏历史条目弹出"
            requiredSlotKey="wbrFull + layoutJson"
            actionSummary="对应 SceneWbr.tsx（document-typewriter-reveal，文档内容逐段生成并同步归档侧栏）"
          />
        )}
      </Sequence>

      {/* Shot 9: Title Card 4 */}
      <Sequence from={shots.card3.from} durationInFrames={shots.card3.duration}>
        <TitleBreathCard skin={skin} duration={shots.card3.duration} spec={config.titleCards.card3} />
      </Sequence>

      {/* Shot 10: Outro Group Photo + Wordmark Lockup */}
      <Sequence from={shots.outro.from} durationInFrames={shots.outro.duration}>
        {isProd ? (
          <ProductionOutro config={config} skin={skin} />
        ) : (
          <NeutralPlaceholderStage
            skin={skin}
            shotId="outro"
            shotLabel={`片尾元素合影组装 · ${config.brand.name}`}
            requiredSlotKey="projectsFull + wbrFull"
            brandName={config.brand.tagline}
            actionSummary="对应 SceneOutroLive.tsx（outro-group-photo-launch，元素飞入合影后字标落定并 hold 满 1 秒）"
          />
        )}
      </Sequence>

      {/* Single-line <= 20-char landscape Chinese subtitles over live shots */}
      {timeline.absoluteCaptions.map((cap, idx) => (
        <Sequence key={`cap-${idx}`} from={cap.from} durationInFrames={cap.duration}>
          <SafeSubtitleBar
            mode="subtitle"
            orientation="landscape"
            skinId={config.skinId}
            text={cap.text}
            durationFrames={cap.duration}
          />
        </Sequence>
      ))}

      {/* Warm flash cuts straddling live feature scene entries */}
      {timeline.flashCutFrames.map((cut) => (
        <Sequence key={`flash-${cut}`} from={Math.max(0, cut - 5)} durationInFrames={10}>
          <FlashCut duration={10} />
        </Sequence>
      ))}
    </AbsoluteFill>
  );
};
