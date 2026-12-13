/**
 * DOM 工厂（通用组件层）
 *
 * 全站唯一建节点入口：只用 textContent 与 className，不做任何 HTML 字符串注入，也不直接改节点内联样式。
 * 两种调用形式都支持：
 *   el('div', 'panel')                       // 旧式：class 字符串
 *   el('div', { class: 'panel', text: '' })  // 新式：属性对象
 *   el('button', { class: 'btn', text: '确定', onClick: fn })
 * 第三个参数可以是文本，也可以是子节点数组。
 */

const PROP_KEYS = new Set(['class', 'text', 'onClick', 'attrs', 'dataset', 'type', 'id', 'title', 'role']);

export function el(tag, classOrProps, textOrChildren) {
  const node = document.createElement(tag);

  if (typeof classOrProps === 'string') {
    if (classOrProps) node.className = classOrProps;
    if (typeof textOrChildren === 'string' || typeof textOrChildren === 'number') {
      node.textContent = String(textOrChildren);
    } else if (Array.isArray(textOrChildren)) {
      for (const child of textOrChildren) if (child) node.appendChild(child);
    }
    return node;
  }

  const props = classOrProps || {};
  if (props.class) node.className = String(props.class);
  if (props.id) node.id = String(props.id);
  if (props.type && 'type' in node) node.type = String(props.type);
  if (props.title) node.title = String(props.title);
  if (props.role) node.setAttribute('role', String(props.role));
  if (props.text !== undefined && props.text !== null) node.textContent = String(props.text);
  if (props.attrs && typeof props.attrs === 'object') {
    for (const [k, v] of Object.entries(props.attrs)) {
      if (v === false || v === null || v === undefined) continue;
      node.setAttribute(k, v === true ? '' : String(v));
    }
  }
  if (props.dataset && typeof props.dataset === 'object') {
    for (const [k, v] of Object.entries(props.dataset)) node.dataset[k] = String(v);
  }
  if (typeof props.onClick === 'function') node.addEventListener('click', props.onClick);

  const children = textOrChildren !== undefined ? textOrChildren : props.children;
  if (typeof children === 'string' || typeof children === 'number') {
    node.textContent = String(children);
  } else if (Array.isArray(children)) {
    for (const child of children) if (child) node.appendChild(child);
  }
  for (const key of Object.keys(props)) {
    if (!PROP_KEYS.has(key) && key !== 'children') {
      // 未识别字段直接忽略，避免悄悄塞进 DOM 属性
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

/** 中文标签兜底：后端枚举一律翻译，页面绝不裸露英文 key。 */
export function labelOf(map, key, fallback = '未知') {
  if (key === null || key === undefined) return fallback;
  const hit = map[String(key)];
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
