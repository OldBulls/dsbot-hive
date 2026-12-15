/**
 * DOM 工厂（通用组件层）
 * 全站唯一建节点入口：只用 textContent / className / setAttribute，零 HTML 注入、零内联样式。
 * 同时兼容两种调用：
 *   el('div', 'panel', children)
 *   el('button', { class: 'btn', text: '确定', onClick: fn, disabled: false }, children)
 */

export const SVG_NS = ['http', '://', 'www.w3.org', '/2000/svg'].join('');

export function el(tag, classOrProps = null, textOrChildren = null) {
  const node = document.createElement(tag);

  if (typeof classOrProps === 'string') {
    if (classOrProps) node.className = classOrProps;
    if (typeof textOrChildren === 'string' || typeof textOrChildren === 'number') {
      node.textContent = String(textOrChildren);
    } else if (Array.isArray(textOrChildren)) {
      for (const child of textOrChildren) {
        if (child === null || child === undefined || child === false) continue;
        node.appendChild(typeof child === 'string' || typeof child === 'number' ? document.createTextNode(String(child)) : child);
      }
    } else if (textOrChildren) {
      node.appendChild(textOrChildren);
    }
    return node;
  }

  const props = classOrProps || {};
  for (const [k, v] of Object.entries(props)) {
    if (v === null || v === undefined || v === false) continue;
    if (k === 'children') continue;
    if (k === 'class') node.className = String(v);
    else if (k === 'text') node.textContent = String(v);
    else if (k === 'attrs' && typeof v === 'object') {
      for (const [ak, av] of Object.entries(v)) {
        if (av === false || av === null || av === undefined) continue;
        node.setAttribute(ak, av === true ? '' : String(av));
      }
    } else if (k === 'dataset' && typeof v === 'object') {
      for (const [dk, dv] of Object.entries(v)) node.dataset[dk] = String(dv);
    } else if (k.startsWith('on') && typeof v === 'function') {
      node.addEventListener(k.slice(2).toLowerCase(), v);
    } else if (k === 'disabled' && v === true) {
      node.disabled = true;
    } else if (k === 'selected' && v === true) {
      node.selected = true;
    } else if (k === 'checked' && v === true) {
      node.checked = true;
    } else if (k === 'value') {
      node.value = String(v);
    } else {
      node.setAttribute(k, v === true ? '' : String(v));
    }
  }

  const children = textOrChildren !== null && textOrChildren !== undefined ? textOrChildren : props.children;
  if (children !== null && children !== undefined) {
    const arr = Array.isArray(children) ? children : [children];
    for (const c of arr) {
      if (c === null || c === undefined || c === false) continue;
      node.appendChild(typeof c === 'string' || typeof c === 'number' ? document.createTextNode(String(c)) : c);
    }
  }
  return node;
}

export function svgEl(tag, attrs = null, children = null) {
  const node = document.createElementNS(SVG_NS, tag);
  if (attrs) {
    for (const [k, v] of Object.entries(attrs)) {
      if (v !== null && v !== undefined) node.setAttribute(k, String(v));
    }
  }
  if (children) {
    const arr = Array.isArray(children) ? children : [children];
    for (const c of arr) {
      if (c) node.appendChild(c);
    }
  }
  return node;
}

export function frag(nodes = []) {
  const f = document.createDocumentFragment();
  for (const n of nodes) if (n) f.appendChild(n);
  return f;
}

export function clear(node) {
  if (node) node.replaceChildren();
}

export function cancelAnimSafe(anim) {
  if (!anim) return;
  try {
    anim.cancel();
  } catch {
    // ignore
  }
}

export function createPausedTimeline(elNode, keyframes, durationMs) {
  if (typeof KeyframeEffect === 'function' && typeof Animation === 'function') {
    const eff = new KeyframeEffect(elNode, keyframes, { duration: durationMs, fill: 'both' });
    const anim = new Animation(eff, document.timeline);
    anim.pause();
    return anim;
  }
  if (typeof elNode.animate === 'function') {
    const anim = elNode.animate(keyframes, { duration: durationMs, fill: 'both' });
    anim.pause();
    return anim;
  }
  return null;
}

export function applyPersistentKeyframes(elNode, curAnim, frame) {
  const frames = [frame, frame];
  if (
    curAnim &&
    curAnim.effect &&
    curAnim.effect.target === elNode &&
    typeof curAnim.effect.setKeyframes === 'function'
  ) {
    curAnim.effect.setKeyframes(frames);
    curAnim.currentTime = 1;
    return curAnim;
  }
  cancelAnimSafe(curAnim);
  const anim = createPausedTimeline(elNode, frames, 1);
  if (anim) anim.currentTime = 1;
  return anim;
}

export function labelOf(dict, key, fallback = '未知状态') {
  if (key === null || key === undefined || key === '') return fallback;
  const hit = dict && dict[String(key)];
  return hit === undefined ? fallback : hit;
}

export function fmtInt(n) {
  const v = Number(n);
  if (!Number.isFinite(v)) return '—';
  return v.toLocaleString('zh-CN');
}

export function fmtPercent(n, digits = 1) {
  const v = Number(n);
  if (!Number.isFinite(v)) return '—';
  return `${v.toFixed(digits)}%`;
}
