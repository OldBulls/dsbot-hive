// SPDX-License-Identifier: MIT | Copyright (c) 2026 OldBulls
import { check, list, num, text, image, clock, theme, stage, box, center, card, settle, mix, clamp } from './stage.mjs';
export function computeBentoMapState(i) {
    const s = clock(i), { v, t, w, h } = s, n = list(i.cards, 4, 8, 'cards').length;
    const dive = i.mode === 'checkin_dive', recap = i.mode === 'recap_freeze';
    check(dive || recap || i.mode === 'overview_stamp', 'mode');
    const done = list(i.completedIndices ?? [], 0, n, 'completedIndices');
    done.forEach(j => num(j, 0, n - 1, 'completedIndices'));
    check(new Set(done).size === done.length, '重复勾选');
    const active = num(i.activeIndex ?? 0, 0, n - 1, 'activeIndex');
    if (dive)
        check(!done.includes(active), '当前节点已完成');
    const groups = list(i.phaseGroups ?? [], 0, n, 'phaseGroups');
    const group = new Map(), order = new Map();
    check(new Set(groups.map(g => g.id)).size === groups.length, '重复分组');
    for (const [rank, g] of groups.entries()) {
        text(g.id, 32);
        for (const j of list(g.cardIndices, 1, n, 'cardIndices')) {
            num(j, 0, n - 1, 'cardIndices');
            check(!group.has(j) && (!i.cards[j].phaseGroupId || i.cards[j].phaseGroupId === g.id), '分组冲突');
            group.set(j, text(g.label, 5));
            order.set(j, rank);
        }
    }
    if (groups.length || i.cards.some(x => x.phaseGroupId !== undefined))
        check(group.size === n, "分组未覆盖全部节点");
    const cols = v || n === 4 ? 2 : 3, rows = Math.ceil(n / cols), rail = v ? 0 : 180;
    const cw = (w - rail - 24 * (cols - 1)) / cols, rh = (h - 100) / rows;
    const stamp = i.mode === 'overview_stamp' && i.thesisStampText ? clamp((t - 3 * (n - 1) - 14) / 10) : 0;
    const zoom = dive ? settle((t - 35) / 14) : 0;
    const tiles = i.cards.map((item, j) => {
        text(item.title, 8);
        text(item.indexLabel, 2);
        image(item.thumbSrc);
        if (item.subtitle !== undefined)
            text(item.subtitle, 6);
        const row = Math.floor(j / cols), z = j === active ? zoom : 0;
        const enter = i.mode === 'overview_stamp' ? settle((t - j * 3) / 14) : 1;
        const tick = recap ? 1 : done.includes(j) ? (dive && j === done.at(-1) ? settle(t / 8) : 1) : 0;
        const phase = order.get(j) ?? row;
        const pulse = recap ? Math.sin(Math.PI * clamp((t - phase * 5) / 12)) : 0;
        return { x: mix(rail + j % cols * (cw + 24), 0, z), y: mix(row * rh + (v ? 46 : 0) + 18 * (1 - enter), 0, z),
            width: mix(cw, w, z), height: mix(rh - (v ? 70 : 24), h, z), tick, pulse, z,
            opacity: enter * (1 - .55 * stamp) * (j === active ? 1 : 1 - .68 * zoom) };
    });
    const current = order.get(active);
    const entering = dive && current !== undefined && !done.some(j => order.get(j) === current);
    const phaseProgress = groups.map((_, rank) => entering && rank === current ? settle(t / 8) : 1);
    return { ...s, tiles, stamp, zoom, recap, group, order, phaseProgress, rows, cols, rh, freezeFrom30: recap ? Math.max(24, ((groups.length || rows) - 1) * 5 + 12) : dive ? 49 : 3 * (n - 1) + 24 };
}
export function renderBentoMapMarkup(i, skin, sample) {
    const s = computeBentoMapState({ ...i, frame: sample.frame, fps: sample.fps }), c = theme(i, skin);
    const { w, h, v, t } = s;
    let out = '';
    for (let r = 0; r < s.rows; r++) {
        const indices = Array.from({ length: s.cols }, (_, k) => r * s.cols + k).filter(j => s.group.has(j));
        const starts = indices.filter((j, k) => indices.findIndex(n => s.order.get(n) === s.order.get(j)) === k);
        const size = (v ? w : s.rh - 24) / starts.length;
        starts.forEach((j, k) => {
            const p = s.phaseProgress[s.order.get(j)];
            out += box(v ? k * size : 0, r * s.rh + (v ? 0 : k * size), v ? size - 8 : 158, v ? 42 : size - 6, center + `opacity:${p * (1 - s.zoom)};color:${c.muted};font-size:26px;transform:translateX(${12 * (p - 1)}px);${v ? 'border-top' : 'border-left'}:3px solid ${c.accent};border-radius:12px`, s.group.get(j));
        });
    }
    s.tiles.forEach((a, j) => {
        const item = i.cards[j], small = a.height < 250;
        const head = box(24, 24, a.width - 48, 42, 'display:flex;align-items:center;gap:12px;font-size:26px', `<b style="${center}background:${c.ink};color:${c.paper};border-radius:12px;width:54px;height:42px;font-size:24px">${text(item.indexLabel, 2)}</b>${text(item.title, 8)}`);
        const foot = item.subtitle ? box(24, a.height - 54, a.width - 48, 30, center + `font-size:24px;color:${c.muted}`, text(item.subtitle, 6)) : '';
        const img = box(24, 76, a.width - 48, a.height - (foot ? 138 : 100), `overflow:hidden;border-radius:${small ? 10 : 16}px;background:${c.bg}`, image(item.thumbSrc));
        const tick = box(a.width - 66, 24, 42, 42, center + `opacity:${a.tick};transform:scale(${a.tick});border-radius:50%;background:${c.green};color:${c.paper}`, '✓');
        out += box(a.x, a.y, a.width, a.height, card + `opacity:${a.opacity};z-index:${a.z ? 2 : 0};background:${c.paper};outline:${4 * a.pulse}px solid ${c.accent}`, head + img + foot + tick);
    });
    const pill = center + `background:${c.ink};color:${c.paper};border-radius:60px;font-size:38px;z-index:3;`;
    if (s.stamp)
        out += box((w - 610) / 2, h / 2 - 55, 610, 110, pill + 'opacity:' + s.stamp, text(i.thesisStampText, 10));
    if (s.recap && i.recapSummaryPair) {
        const pair = list(i.recapSummaryPair, 2, 2, 'recapSummaryPair');
        out += box((w - 760) / 2, h - 88, 760, 86, pill + 'opacity:' + settle(t / 24), pair.map(x => text(x, 8)).join('　·　'));
    }
    return stage(s, c, out);
}
