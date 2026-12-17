// SPDX-License-Identifier: MIT | Copyright (c) 2026 OldBulls
import { check, list, num, text, clock, theme, stage, box, center, card, settle, clamp } from './stage.mjs';
export function computeWorkloadState(i) {
    const s = clock(i), { t } = s;
    if (i.variant === 'gantt_24h') {
        const ratio = num(i.humanActiveMinutes, 0, 1440, 'humanActiveMinutes') / 1440;
        list(i.autoParallelTracks, 1, 5, 'autoParallelTracks').forEach(x => text(x, 8));
        return { ...s, ratio, strike: 0, reveal: 0, grow: settle(t / 16, .16, .3), layers: [], freezeFrom30: 32 };
    }
    check(i.variant === 'step_time_collapse', 'variant');
    list(i.steps, 4, 7, 'steps').forEach(x => {
        text(x.name, 8);
        check(['human', 'auto'].includes(x.owner), 'owner');
        num(x.minutes, 0, 1440, 'minutes');
    });
    text(i.legacyTotalText, 12);
    text(i.newHumanTotalText, 12);
    const count = num(i.concurrencyStackCount ?? 1, 1, 8, 'concurrencyStackCount');
    return { ...s, ratio: 0, grow: 1, strike: clamp((t - 18) / 10), reveal: settle((t - 28) / 10),
        layers: Array.from({ length: count - 1 }, (_, j) => (j + 1) * 10 * settle((t - 40 - j * 3) / 10)), freezeFrom30: count > 1 ? 50 + 3 * (count - 2) : 38 };
}
export function renderWorkloadMarkup(i, skin, sample) {
    const s = computeWorkloadState({ ...i, frame: sample.frame, fps: sample.fps }), c = theme(i, skin, 'warm-editorial');
    const { w, h, t, v } = s;
    if (i.variant === 'gantt_24h') {
        const width = w - 80, bh = v ? 82 : 60;
        const bar = (y, len, color, label = '') => box(40, y, width, bh, `border-radius:14px;background:${c.muted}18`, box(0, 0, len, bh, `border-radius:12px;background:${color}`, '') +
            (label ? box(24, 0, width - 48, bh, `display:flex;align-items:center;color:${c.paper};font-size:34px;opacity:${settle((t - 16) / 10)}`, label) : ''));
        const ruler = box(40, 30, width, 52, 'display:flex;justify-content:space-between;font-size:34px', ['00', '06', '12', '18', '24'].map(x => `<span>${x}:00</span>`).join(''));
        const header = (y, title, right) => box(40, y, width, 60, `display:flex;justify-content:space-between;align-items:center;font-size:34px;color:${c.muted}`, `<b style="color:${c.ink}">${title}</b>${right}`);
        const real = width * s.ratio;
        const top = v ? 188 : 174, bottom = v ? 490 : 378;
        let inner = ruler + header(top - 64, '人工介入', i.humanDayContextLabel ? text(i.humanDayContextLabel, 10) : '') +
            bar(top, real * s.grow, c.accent) + header(bottom - 64, '自动并行', i.outputLabel ? text(i.outputLabel, 10) : '');
        // 极短时段保留真实条宽，独立引线标记不参与比例计算。
        inner += box(40 + Math.min(real / 2, width - 300), top + bh, 300, 56, `border-left:12px solid ${c.accent};padding-left:18px;display:flex;align-items:center;font-size:34px;opacity:${settle((t - 16) / 10)}`, i.humanActiveMinutes + ' 分钟');
        i.autoParallelTracks.forEach((x, j) => { inner += bar(bottom + j * (bh + 12), width * s.grow, c.ink, text(x, 8)); });
        return stage(s, c, box(0, v ? 36 : 0, w, bottom + i.autoParallelTracks.length * (bh + 12) + 30, card + 'background:' + c.paper, inner));
    }
    const count = s.layers.length + 1, offset = 10 * (count - 1), W = w - offset, H = h - offset;
    let back = '';
    s.layers.forEach(d => { if (d > 0)
        back = box(d, offset - d, W, H, card + `background:${c.paper};outline:2px solid ${c.muted}55`, '') + back; });
    let body = box(34, 28, W - 68, 54, 'display:flex;justify-content:space-between;font-size:34px', '工序用时' + (count > 1 ? `<span style="opacity:${settle((t - 40) / 10)}">支持 ${count} 项并发</span>` : ''));
    const col = v ? W - 68 : W * .49, rh = v ? Math.min(142, (H - 410) / i.steps.length) : Math.min(114, (H - 138) / i.steps.length);
    i.steps.forEach((x, j) => {
        const tag = x.owner === 'human' ? `<b style="background:${c.ink};color:${c.paper};border-radius:28px;padding:8px 16px;font-size:26px">人工确认</b>` : '自动';
        body += box(34, 98 + j * rh, col, rh, `display:grid;grid-template-columns:1fr 150px 164px;align-items:center;border-top:2px solid ${c.muted}22;font-size:30px`, `<span>${text(x.name, 8)}</span><span>${tag}</span><span style="text-align:right">${x.minutes} 分钟</span>`);
    });
    const x = v ? 34 : W * .55, y = v ? Math.min(H - 292, 150 + i.steps.length * rh) : 228, width = v ? W - 68 : W * .43;
    body += box(x, y, width, 92, center + 'font-size:42px;color:' + c.muted, `<span style="position:relative">${text(i.legacyTotalText, 12)}${box(0, 22, 100, 6, `width:${100 * s.strike}%;background:${c.red}`, '')}</span>`);
    body += box(x, y + 108, width, 116, center + `font-size:${Math.min(78, Math.floor(width / Math.max(1, [...i.newHumanTotalText].length + .5)))}px;opacity:${s.reveal};color:${c.ink};font-weight:900;background:${c.accent}20;border-radius:24px`, text(i.newHumanTotalText, 12));
    return stage(s, c, back + box(0, offset, W, H, card + 'background:' + c.paper, body));
}
