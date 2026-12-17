/**
 * Derived from:
 * - vendor/video-shotcraft/assets/lib/FlatPanel.tsx (Apache-2.0, Copyright 2026 Wei Yihao)
 * - vendor/video-shotcraft/assets/lib/helpers/camera.tsx (Apache-2.0, Copyright 2026 Wei Yihao)
 * - vendor/video-shotcraft/assets/lib/helpers/shake.ts (Apache-2.0, Copyright 2026 Wei Yihao)
 *
 * Modified 2026-12-18 by OldBulls under Apache-2.0: sample drift at the composition frame rate.
 * Modified 2026-12-16 by OldBulls under Apache-2.0 (NOT relicensed to MIT):
 * - Wraps untouched upstream FlatPanel.tsx inside Remotion <ThreeCanvas> with deterministic
 *   texture loading (`delayRender` + `new Image()` -> `THREE.Texture`, with safe unmount/swap cleanup)
 *   and non-mutating 3D camera rig;
 * - Binds 4 director-cut-studio skin lighting presets, optional neutral CanvasTexture test
 *   fixture card (for media-free verification), safe-zone header badge, and SafeSubtitleBar.
 *
 * Optional Peer Dependencies: three, @react-three/fiber, @remotion/three, remotion, react.
 */

import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { useFrame, useThree } from '@react-three/fiber';
import { ThreeCanvas } from '@remotion/three';
import {
  AbsoluteFill,
  cancelRender,
  continueRender,
  delayRender,
  staticFile,
  useCurrentFrame,
  useVideoConfig,
} from 'remotion';
import { FlatPanel } from '../../../vendor/video-shotcraft/assets/lib/FlatPanel.tsx';
import { resolveSkinTokens, type SkinId, type SkinTokens } from '../../_shared/skins.ts';
import { resolveSafeZone, type AspectOrientation } from '../../_shared/safety.ts';
import { SafeSubtitleBar } from '../../video-shotcraft-hud/src/SafeSubtitleBar.tsx';
import {
  buildPresetCameraKeyframes,
  computeDeskCardDimensions,
  evaluateCameraRig3D,
  resolveStage3DLighting,
  type CamKeyframe3D,
  type DeskCardSpec,
  type Stage3DCameraPreset,
} from './stage3d-math.ts';

function buildNeutralFixtureTexture(
  skin: SkinTokens,
  title: string,
  lines: string[],
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 1600;
  canvas.height = 1000;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = skin.surface;
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  // Subtle top accent bar
  ctx.fillStyle = skin.accentPrimary;
  ctx.fillRect(0, 0, canvas.width, 16);

  // Border hairline
  ctx.strokeStyle = skin.borderSubtle;
  ctx.lineWidth = 4;
  ctx.strokeRect(2, 2, canvas.width - 4, canvas.height - 4);

  // Neutral fixture badge
  ctx.fillStyle = skin.surfaceElevated;
  ctx.fillRect(72, 68, 340, 56);
  ctx.fillStyle = skin.accentPrimary;
  ctx.font = '700 28px "PingFang SC", "Noto Sans SC", system-ui, sans-serif';
  ctx.fillText('组件验证夹具 · 3D 卡片', 96, 106);

  // Title
  ctx.fillStyle = skin.textPrimary;
  ctx.font = '800 62px "PingFang SC", "Noto Sans SC", system-ui, sans-serif';
  ctx.fillText(title, 72, 224);

  // Divider
  ctx.fillStyle = skin.borderSubtle;
  ctx.fillRect(72, 266, canvas.width - 144, 3);

  // Body lines
  const safeLines = lines.length > 0 ? lines : ['中性结构验证卡面，正式出片时替换为真实 2x 界面截图'];
  safeLines.slice(0, 5).forEach((line, idx) => {
    const y = 356 + idx * 116;
    ctx.fillStyle = skin.surfaceElevated;
    ctx.fillRect(72, y - 54, canvas.width - 144, 88);
    ctx.fillStyle = skin.accentPrimary;
    ctx.fillRect(72, y - 54, 10, 88);
    ctx.fillStyle = skin.textPrimary;
    ctx.font = '600 36px "PingFang SC", "Noto Sans SC", system-ui, sans-serif';
    ctx.fillText(line, 108, y + 4);
  });

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  tex.needsUpdate = true;
  return tex;
}

type DelayHandleEntry = {
  handle: number;
  released: boolean;
};

const LoadedFlatPanel: React.FC<{
  card: DeskCardSpec;
  skin: SkinTokens;
  defaultGlow: number;
}> = ({ card, skin, defaultGlow }) => {
  const { gl, scene, camera, invalidate } = useThree();
  const [loadedTex, setLoadedTex] = useState<THREE.Texture | null>(null);
  const [pendingEntry, setPendingEntry] = useState<DelayHandleEntry | null>(null);
  const activeHandleRef = useRef<DelayHandleEntry | null>(null);
  const dims = computeDeskCardDimensions(card.aspectRatio ?? 16 / 10, card.width ?? 3.2);

  const releaseHandle = useCallback((entry: DelayHandleEntry | null) => {
    if (!entry || entry.released) return;
    entry.released = true;
    if (activeHandleRef.current === entry) {
      activeHandleRef.current = null;
    }
    continueRender(entry.handle);
  }, []);

  const fallbackTex = useMemo(() => {
    if (card.textureSrc) return null;
    return buildNeutralFixtureTexture(
      skin,
      card.fixtureTitle ?? '3D 桌面平铺卡片验证',
      card.fixtureLines ?? [
        'FlatPanel 接触阴影 + 透视运镜验证',
        '保留 Apache-2.0 许可与 Wei Yihao 署名',
        '正式出片请传入真实脱敏 2x 截图 textureSrc',
      ],
    );
  }, [card.textureSrc, card.fixtureTitle, card.fixtureLines, skin]);

  useEffect(() => {
    if (!card.textureSrc) {
      setLoadedTex(null);
      setPendingEntry(null);
      releaseHandle(activeHandleRef.current);
      return;
    }
    releaseHandle(activeHandleRef.current);
    const entry: DelayHandleEntry = {
      handle: delayRender(`Loading 3D FlatPanel texture: ${card.textureSrc}`),
      released: false,
    };
    activeHandleRef.current = entry;
    setLoadedTex(null);
    setPendingEntry(entry);
    let disposed = false;

    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      if (disposed) {
        releaseHandle(entry);
        return;
      }
      const tex = new THREE.Texture(img);
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.anisotropy = Math.min(8, gl.capabilities.getMaxAnisotropy());
      tex.minFilter = THREE.LinearMipmapLinearFilter;
      tex.magFilter = THREE.LinearFilter;
      tex.generateMipmaps = true;
      tex.needsUpdate = true;
      setLoadedTex(tex);
    };
    img.onerror = () => {
      if (disposed) {
        releaseHandle(entry);
        return;
      }
      entry.released = true;
      if (activeHandleRef.current === entry) {
        activeHandleRef.current = null;
      }
      cancelRender(new Error(`Failed loading 3D FlatPanel texture: ${card.textureSrc}`));
    };
    img.src = staticFile(card.textureSrc);

    return () => {
      disposed = true;
      img.onload = null;
      img.onerror = null;
      releaseHandle(entry);
    };
  }, [card.textureSrc, gl, releaseHandle]);

  // Release Remotion delayRender ONLY after React commits the new texture to FlatPanel
  // and Three.js has rendered at least two frames with the bound texture shader.
  // Cleanup also releases the handle if unmounted or swapped between onload and the two rAF ticks.
  useEffect(() => {
    if (!loadedTex || !pendingEntry || pendingEntry.released) return;
    let cancelled = false;
    let raf1 = 0;
    let raf2 = 0;
    const entryToRelease = pendingEntry;
    invalidate();
    gl.render(scene, camera);
    raf1 = requestAnimationFrame(() => {
      if (cancelled) return;
      gl.render(scene, camera);
      raf2 = requestAnimationFrame(() => {
        if (cancelled) return;
        gl.render(scene, camera);
        setPendingEntry(null);
        releaseHandle(entryToRelease);
      });
    });
    return () => {
      cancelled = true;
      cancelAnimationFrame(raf1);
      cancelAnimationFrame(raf2);
      releaseHandle(entryToRelease);
    };
  }, [loadedTex, pendingEntry, gl, scene, camera, invalidate, releaseHandle]);

  useEffect(() => {
    return () => {
      loadedTex?.dispose();
      fallbackTex?.dispose();
    };
  }, [loadedTex, fallbackTex]);

  const activeTex = card.textureSrc ? loadedTex : fallbackTex;
  const pos: [number, number, number] = card.position
    ? [card.position[0], card.position[1], card.position[2]]
    : [0, 0.02, 0];

  // Key forces clean MeshStandardMaterial shader compilation when transitioning from null -> loaded texture
  return (
    <FlatPanel
      key={activeTex ? `tex-${card.id}-ready` : `tex-${card.id}-pending`}
      texture={activeTex}
      width={dims.width}
      height={dims.height}
      position={pos}
      yaw={card.yaw ?? 0}
      opacity={card.opacity ?? 1}
      glow={card.glow ?? defaultGlow}
      shadow={card.shadow ?? true}
    />
  );
};

const DeterministicRig3D: React.FC<{
  keyframes: CamKeyframe3D[];
  shake: number;
  frame: number;
}> = ({ keyframes, shake, frame }) => {
  const { camera } = useThree();
  const { fps } = useVideoConfig();
  const pose = useMemo(
    () => evaluateCameraRig3D({ keyframes, frame, fps, shake }),
    [keyframes, frame, fps, shake],
  );

  // Both the texture commit and the render loop need the same absolute pose.
  const applyPose = () => {
    camera.position.set(pose.pos[0], pose.pos[1], pose.pos[2]);
    camera.lookAt(pose.look[0], pose.look[1], pose.look[2]);
    if (camera instanceof THREE.PerspectiveCamera) {
      camera.fov = pose.fov;
      camera.updateProjectionMatrix();
    }
  };

  useLayoutEffect(() => {
    applyPose();
  });

  useFrame(() => {
    applyPose();
  });

  return null;
};

export type DeskCardStage3DProps = {
  cards: DeskCardSpec[];
  eyebrow?: string;
  title?: string;
  cameraPreset?: Stage3DCameraPreset;
  keyframes?: CamKeyframe3D[];
  shake?: number;
  skinId?: SkinId;
  orientation?: AspectOrientation;
  showDeskGrid?: boolean;
  subtitle?: string;
  subtitleDurationFrames?: number;
  safeBottomPx?: number;
  frame?: number;
};

export const DeskCardStage3D: React.FC<DeskCardStage3DProps> = ({
  cards,
  eyebrow,
  title,
  cameraPreset = 'hero-glide',
  keyframes,
  shake = 0.012,
  skinId = 'warm-editorial',
  orientation = 'landscape',
  showDeskGrid = true,
  subtitle,
  subtitleDurationFrames,
  safeBottomPx,
  frame: frameProp,
}) => {
  const ownFrame = useCurrentFrame();
  const { durationInFrames } = useVideoConfig();
  const frame = frameProp ?? ownFrame;
  const skin = resolveSkinTokens(skinId);
  const lighting = resolveStage3DLighting(skinId);
  const safe = resolveSafeZone(orientation, safeBottomPx);

  const resolvedKeyframes = useMemo(
    () =>
      keyframes && keyframes.length > 0
        ? keyframes
        : buildPresetCameraKeyframes(cameraPreset, durationInFrames, orientation),
    [keyframes, cameraPreset, durationInFrames, orientation],
  );

  const initialPose = evaluateCameraRig3D({ keyframes: resolvedKeyframes, frame: 0, shake: 0 });

  return (
    <AbsoluteFill
      data-adapted-component="shotcraft-3d-desk-card-stage"
      data-skin={skin.id}
      data-orientation={orientation}
      style={{ backgroundColor: lighting.backdropColor, overflow: 'hidden' }}
    >
      <ThreeCanvas
        width={safe.width}
        height={safe.height}
        camera={{
          position: initialPose.pos,
          fov: initialPose.fov,
          near: 0.1,
          far: 100,
        }}
        gl={{ antialias: true, preserveDrawingBuffer: true }}
      >
        <color attach="background" args={[lighting.backdropColor]} />
        <ambientLight color={lighting.ambientColor} intensity={lighting.ambientIntensity} />
        <directionalLight
          color={lighting.keyLightColor}
          intensity={lighting.keyLightIntensity}
          position={[3.5, 6.5, 4.0]}
        />
        <directionalLight
          color={lighting.rimLightColor}
          intensity={lighting.rimLightIntensity}
          position={[-4.0, 2.5, -3.0]}
        />

        {/* Subtle desk surface */}
        <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.005, 0]}>
          <planeGeometry args={[28, 28]} />
          <meshStandardMaterial color={lighting.deskColor} roughness={0.92} metalness={0.0} />
        </mesh>

        {showDeskGrid ? (
          <gridHelper
            args={[18, 24, lighting.deskGridColor, lighting.deskGridColor]}
            position={[0, 0.001, 0]}
          />
        ) : null}

        {cards.map((card) => (
          <LoadedFlatPanel
            key={card.id}
            card={card}
            skin={skin}
            defaultGlow={lighting.panelGlow}
          />
        ))}

        <DeterministicRig3D keyframes={resolvedKeyframes} shake={shake} frame={frame} />
      </ThreeCanvas>

      {/* Optional top editorial header strictly inside safe zone */}
      {eyebrow || title ? (
        <div
          style={{
            position: 'absolute',
            top: safe.top,
            left: safe.left,
            right: safe.right,
            pointerEvents: 'none',
          }}
        >
          {eyebrow ? (
            <div
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 12,
                padding: '6px 18px',
                borderRadius: skin.borderRadius.pill,
                background: skin.glassOverlay,
                border: `1px solid ${skin.borderSubtle}`,
                color: skin.accentPrimary,
                fontFamily: skin.fontMono,
                fontSize: 22,
                fontWeight: 700,
                letterSpacing: 1.2,
              }}
            >
              <span>{eyebrow}</span>
            </div>
          ) : null}
          {title ? (
            <div
              style={{
                marginTop: 12,
                fontFamily: skin.fontDisplay,
                fontSize: orientation === 'vertical' ? 52 : 46,
                fontWeight: 800,
                lineHeight: 1.18,
                color: skin.textPrimary,
                textShadow: skin.isDark ? '0 4px 18px rgba(0,0,0,0.65)' : '0 2px 12px rgba(255,255,255,0.85)',
              }}
            >
              {title}
            </div>
          ) : null}
        </div>
      ) : null}

      {/* Optional single-line Chinese subtitle overlay */}
      {subtitle ? (
        <SafeSubtitleBar
          text={subtitle}
          durationFrames={subtitleDurationFrames ?? durationInFrames}
          mode="subtitle"
          orientation={orientation}
          skinId={skinId}
          safeBottomPx={safeBottomPx}
          frame={frame}
        />
      ) : null}
    </AbsoluteFill>
  );
};
