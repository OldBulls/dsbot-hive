export function check(condition, field) {
    if (!condition)
        throw new RangeError('参数无效：' + field);
}
export function num(n, min, max, key, integer = true) {
    check(Number.isFinite(n) && (!integer || Number.isInteger(n)) && n >= min && n <= max, key);
    return n;
}
export function list(xs, min, max, key) {
    check(Array.isArray(xs) && xs.length >= min && xs.length <= max && Array.from(xs).every(x => x != null), key);
    return xs;
}
export function text(x, max, key = '文案') {
    check(typeof x === 'string' && x.trim() && [...x].length <= max && !/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u.test(x), key);
    return x.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;').replaceAll("'", "&#39;");
}
export function image(src, style = '') {
    check(typeof src === 'string' && src.length <= 240 && /^(?:[\p{L}\p{N}_-]+\/)*[\p{L}\p{N}_-]+\.(png|jpe?g|webp)$/iu.test(src), '本地相对图片路径');
    return `<img alt="" src="${src}" style="width:100%;height:100%;object-fit:contain;display:block;${style}">`;
}
export const clamp = (n) => Math.max(0, Math.min(1, n));
export const mix = (x, y, t) => x + (y - x) * t;
// 单调曲线反求横坐标
export function settle(t, a = .22, b = .36) {
    if (t <= 0 || t >= 1)
        return clamp(t);
    let l = 0, r = 1;
    for (let i = 0; i < 18; i++) {
        const p = (l + r) / 2, q = 1 - p;
        if (3 * p * q * (q * a + p * b) + p ** 3 < t)
            l = p;
        else
            r = p;
    }
    return 1 - (1 - (l + r) / 2) ** 3;
}
export function clock(i) {
    const frame = num(i.frame ?? 0, 0, 1e8, 'frame'), fps = num(i.fps ?? 30, 1, 240, 'fps', false);
    check(['16:9', '9:16'].includes(i.orientation ?? '16:9'), 'orientation');
    const v = i.orientation === '9:16';
    return { frame, fps, t: frame * 30 / fps, v, w: v ? 808 : 1600, h: v ? 1220 : 760 };
}
export function theme(i, skin = {}, fallback = 'clean-product-glass') {
    const id = i.skinId ?? skin.id ?? fallback;
    check(typeof id === 'string' && ['clean-product-glass', 'obsidian-terminal', 'alert-ledger', 'warm-editorial'].includes(id), 'skinId');
    check(!skin.id || skin.id === id, '皮肤不匹配');
    const dark = id === 'obsidian-terminal' || id === 'alert-ledger', warm = id === 'warm-editorial';
    function color(k, d) { const s = skin[k] ?? d; check(typeof s === 'string' && /^#[0-9a-f]{6}$/i.test(s), k); return s; }
    return { bg: color('canvasBg', dark ? '#0B0F17' : warm ? '#F6F3EC' : '#EEF2F6'), paper: color('surface', dark ? '#131A26' : '#FFFFFF'),
        ink: color('textPrimary', dark ? '#F1F5F9' : '#0F172A'), muted: color('textSecondary', dark ? '#94A3B8' : '#475569'),
        accent: color('accentPrimary', id === 'alert-ledger' ? '#F59E0B' : dark ? '#22D3EE' : warm ? '#C26D1F' : '#2563EB'),
        green: color('statusSafe', dark ? '#34D399' : '#047857'), red: color('statusDanger', dark ? '#FB7185' : '#DC2626'),
        font: typeof skin.fontBody === 'string' && /^[\p{L}\p{N} ,"'-]+$/u.test(skin.fontBody) ? skin.fontBody.replaceAll('"', "'") : 'system-ui,sans-serif' };
}
export const center = 'display:flex;align-items:center;justify-content:center;';
export const card = 'border-radius:24px;box-shadow:0 10px 28px #06152b12;';
export const box = (x, y, w, h, css, html) => `<div style="position:absolute;box-sizing:border-box;left:${x}px;top:${y}px;width:${w}px;height:${h}px;${css}">${html}</div>`;
export function stage(s, c, html, back = '', y = s.v ? 220 : 80) {
    return `<section style="position:relative;width:${s.v ? 1080 : 1920}px;height:${s.v ? 1920 : 1080}px;background:${c.bg};overflow:hidden;color:${c.ink};white-space:nowrap;font:650 32px/1.15 ${c.font};font-variant-numeric:tabular-nums">${back}${box(s.v ? 116 : 160, y, s.w, s.h, '', html)}</section>`;
}
