// SPDX-License-Identifier: MIT | Copyright (c) 2026 OldBulls
import { check, list, num, text, image, clock, theme, stage, box, center, card, settle, clamp } from './stage.mjs';
export function computeStepperState(i) {
    const s = clock(i), { v, t, w } = s, steps = list(i.steps, 4, 7, 'steps');
    const ids = new Set();
    steps.forEach((x, j) => {
        text(x.id, 32);
        text(x.num, 2);
        text(x.label, 4);
        if (x.actorTag !== undefined)
            text(x.actorTag, 2);
        num(x.cueStartSec, 0, 86400, 'cueStartSec', false);
        check(!ids.has(x.id) && (j ? x.cueStartSec - steps[j - 1].cueStartSec >= 1.2 - 1e-9 : x.cueStartSec === 0), '工序编号或时间');
        ids.add(x.id);
    });
    const active = num(i.activeStepIndex ?? steps.filter(x => x.cueStartSec * 30 <= t).length - 1, 0, steps.length - 1, 'activeStepIndex');
    const elapsed = t - (i.activeStepIndex === undefined ? steps[active].cueStartSec * 30 : 0);
    const compact = v && steps.length > 4, gap = 12;
    const free = w - (steps.length - 1) * gap;
    const widths = steps.map((_, j) => compact ? (j === active ? free - 78 * (steps.length - 1) : 78) : free / steps.length);
    return { ...s, active, compact, widths, swap: active ? settle(elapsed / 10) : 1, rail: active ? clamp(elapsed / 8) : 1,
        viewport: { x: 0, y: v ? 142 : 102, width: w, height: v ? 1090 : 660 } };
}
export function renderStepperMarkup(i, skin, sample) {
    const s = computeStepperState({ ...i, frame: sample.frame, fps: sample.fps }), c = theme(i, skin);
    const { active, swap, viewport: b, v } = s;
    let x = 0;
    const rail = i.steps.map((step, j) => {
        const current = j === active, prev = j === active - 1, folded = s.compact && !current;
        const w = s.widths[j], done = j < active;
        const label = folded ? '' : text(step.label, 4);
        const actor = !folded && step.actorTag ? `<span style="font-size:24px;">${text(step.actorTag, 2)}</span>` : '';
        const title = `<span>${text(step.num, 2)}${label ? ' ' + label : ''}</span>`;
        const badge = done ? `<span style="opacity:${prev ? s.rail : 1};color:${c.green}">✓</span>` : actor;
        const weight = current ? .72 + .28 * s.rail : prev ? .18 * (1 - s.rail) : 0;
        const tint = (a, b) => `color-mix(in srgb, ${a} ${weight * 100}%, ${b})`;
        const html = box(x, 0, w, v ? 106 : 80, center + `border-radius:40px;gap:4px;flex-direction:column;font-size:24px;background:${tint(c.ink, c.paper)};color:${tint(c.paper, c.ink)}`, title + badge);
        x += w + 12;
        return html;
    }).join('');
    function view(j, old) {
        const step = i.steps[j], src = i.slotView?.[step.id];
        if (i.slotView)
            check(Object.hasOwn(i.slotView, step.id), "缺少证物");
        const content = src !== undefined ? image(src) : `<span>${text(step.label, 4)}</span>`;
        const transform = old ? `scale(${1 - .015 * swap})` : `translateY(${10 * (1 - swap)}px)`;
        return box(32, 32, b.width - 64, b.height - 128, center + `font-size:64px;opacity:${old ? 1 - swap : swap};transform:${transform}`, content);
    }
    const caption = i.stageCaption ? box(32, b.height - 74, b.width - 64, 48, `color:${c.muted};font-size:30px`, text(i.stageCaption, 8)) : '';
    return stage(s, c, rail + box(b.x, b.y, b.width, b.height, card + `background:${c.paper};outline:2px solid ${c.muted}33;transform:none`, (swap < 1 ? view(active - 1, true) : '') + view(active, false) + caption), '', v ? 190 : 64);
}
