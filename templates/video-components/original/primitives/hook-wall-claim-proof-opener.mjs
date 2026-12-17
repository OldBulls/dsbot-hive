// SPDX-License-Identifier: MIT | Copyright (c) 2026 OldBulls
import { check, list, num, text, image, clock, theme, stage, box, center, card, settle, clamp, mix } from './stage.mjs';
export function computeHookWallState(i) {
    const s = clock(i), { t, w, v } = s, split = i.layoutMode === 'split_with_real_proof';
    check(split || i.layoutMode === undefined || i.layoutMode === 'center_hero', 'layoutMode');
    list(i.mosaicThumbs, 6, 24, 'mosaicThumbs').forEach(x => image(x));
    if (split)
        image(i.sideProofCaptureSrc);
    text(i.headline, 10);
    text(i.pillPhaseA, 10);
    text(i.pillPhaseB.prefix, 8);
    text(i.pillPhaseB.accent, 8);
    const a = [...i.pillPhaseA].length, b = [...i.pillPhaseB.prefix, ...i.pillPhaseB.accent].length;
    const p = clamp((t - 30 * num(i.morphAtSec ?? 2.8, 2.6, 3.2, 'morphAtSec', false)) / 10);
    const proof = settle((t - 30 * num(i.sideProofEnterAtSec ?? 2.4, 2.2, 2.6, 'sideProofEnterAtSec', false)) / 10);
    const flat = i.flattenToOrthoAtSec === undefined ? 0 : 1 - (1 - clamp((t - 30 * num(i.flattenToOrthoAtSec, 4.5, 5.5, 'flattenToOrthoAtSec', false)) / 14)) ** 5;
    if (i.metric) {
        num(i.metric.value, 0, 99999999, 'metric.value');
        text(i.metric.unit, 4);
    }
    return { ...s, split, p, proof, flat, angle: 8 * flat - 8, width: split && !v ? w * .54 : w,
        pillWidth: 100 + 40 * mix(a, b, p * p * (3 - 2 * p)), pillOpacity: settle((t - 24) / 10), newText: p >= .4,
        textOpacity: p < .4 ? 1 - p / .4 : (p - .4) / .6 };
}
export function renderHookWallMarkup(i, skin, sample) {
    const s = computeHookWallState({ ...i, frame: sample.frame, fps: sample.fps }), c = theme(i, skin, 'obsidian-terminal');
    const { width: w, v, t, flat, split, proof } = s, W = v ? 1080 : 1920, H = v ? 1920 : 1080;
    const cols = Math.ceil(Math.sqrt(i.mosaicThumbs.length * W / H));
    const wall = box(-W * .2, -H * .2, W * 1.4, H * 1.4, `display:grid;grid-template-columns:repeat(${cols},1fr);grid-auto-rows:1fr;gap:24px;transform:rotate(${s.angle}deg) translateX(${(1 - flat) * Math.min(t, 195) * .43}px);filter:brightness(${.28 + .72 * flat});opacity:${1 - .79 * flat}`, i.mosaicThumbs.map(x => `<div style="min-height:0;min-width:0;overflow:hidden;border-radius:32px;background:${c.paper}">${image(x, 'object-fit:cover')}</div>`).join(''));
    const back = box(0, 0, W, H, `background:rgb(${Math.round(flat * 255)} ${Math.round(flat * 255)} ${Math.round(flat * 255)})`, wall);
    const y = split && v ? 46 : (v ? 410 : 166), fg = flat > .5 ? '#101926' : '#ffffff', bg = flat > .5 ? '#101926' : '#ffffff';
    const title = [...i.headline].map((ch, j) => {
        const q = settle((t - 2 * Math.floor(j / 2)) / 10);
        return `<span style="opacity:${q};transform:translateY(${16 * (1 - q)}px)">${ch === ' ' ? '&#160;' : text(ch, 1)}</span>`;
    }).join('');
    let out = box(0, y, w, 118, center + `font-weight:900;font-size:${Math.min(106, Math.floor(w / 10.5))}px;color:${fg}`, title);
    if (i.metric)
        out += box(0, y + 130, w, 92, center + `font-size:64px;color:${fg}`, Math.round(i.metric.value * settle((t - 18) / 18)).toLocaleString('en-US') + ' ' + text(i.metric.unit, 4));
    const words = s.newText ? text(i.pillPhaseB.prefix, 8) + `<strong style="color:${flat > .5 ? '#72e3ff' : '#1455c2'}">${text(i.pillPhaseB.accent, 8)}</strong>` : text(i.pillPhaseA, 10);
    out += box((w - s.pillWidth) / 2, y + (i.metric ? 255 : 160), s.pillWidth, 102, center + `border-radius:60px;background:${bg};color:${flat > .5 ? 'white' : '#101926'};font-size:38px;opacity:${s.pillOpacity}`, `<span data-pill style="opacity:${s.textOpacity};transform:scale(${Math.min(1, (s.pillWidth - 30) / (40 * (s.newText ? [...i.pillPhaseB.prefix, ...i.pillPhaseB.accent].length : [...i.pillPhaseA].length)))})">${words}</span>`);
    if (split)
        out += box(v ? 0 : s.w * .58, v ? 500 : 36, v ? 808 : s.w * .42, 680, card + `padding:24px;background:${c.paper};opacity:${proof};transform:perspective(1600px) scale(${.94 + .06 * proof}) translateY(${18 * (1 - proof)}px) rotateX(${10 * (1 - proof)}deg)`, image(i.sideProofCaptureSrc));
    return stage(s, c, out, back);
}
