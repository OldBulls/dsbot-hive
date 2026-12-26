// visual-stage-candidate: templates/skill-orchestrator/scripts/visual-stage.mjs
const visual = 'visual-inspiration';
const sequences = {
  assets: [visual],
  reference: [visual],
  web: ['finesse-brief', visual, 'finesse-ui'],
  film: ['director-cut-studio', visual, 'kelip-edit'],
  illustration: [visual, 'baoyu-cover-image'],
  article: [visual, 'baoyu-article-illustrator'],
};
const stageLabel = '按需视觉参考';

const present = (x) => typeof x === 'string' && x.trim().length > 0;
const index = (x) => Number.isSafeInteger(x) && x >= 0;
function requireShape(ok) {
  if (!ok) throw new TypeError();
}
function record(x) {
  requireShape(
    x !== null &&
      typeof x === 'object' &&
      !Array.isArray(x) &&
      [Object.prototype, null].includes(Object.getPrototypeOf(x))
  );
  return x;
}
function data(x, k) {
  const d = Object.getOwnPropertyDescriptor(x, k);
  requireShape(d && Object.hasOwn(d, 'value'));
  return d.value;
}
function list(x, read) {
  requireShape(Array.isArray(x));
  const values = [];
  const n = data(x, 'length');
  for (let i = 0; i < n; i++) values.push(read(data(x, i)));
  return values;
}
function fields(x, keys) {
  record(x);
  const row = Object.create(null);
  for (const k of keys) if (Object.hasOwn(x, k)) row[k] = data(x, k);
  return row;
}
function inspect(input, base) {
  const id = data(record(input), 'requestId');
  requireShape(present(id) || index(id));
  base.requestId = id;
  const spans = list(data(input, 'activeSpans'), (x) => fields(x, ['requestId', 'text', 'start', 'end']));
  const rules = list(data(input, 'objectConstraints'), (x) => {
    const c = fields(x, ['requestId', 'kind', 'value', 'span']);
    if (Array.isArray(c.span)) c.span = list(c.span, (v) => v);
    return c;
  });
  const p = record(data(input, 'toolPolicy'));
  const tools = (k) =>
    list(data(p, k), (v) => {
      requireShape(present(v));
      return v;
    });
  const denied = tools('denied');
  tools('protected');
  tools('waived');
  const only = data(p, 'onlyTools') === null ? null : tools('onlyTools');
  const issues = list(data(input, 'issues'), () => true);
  return {
    spans,
    rules,
    issues,
    allowed: (k) => !denied.includes(k) && (only === null || only.includes(k)),
  };
}
function validEvidence(id, spans, rules) {
  const bound = (x) => !Object.hasOwn(x, 'requestId') || x.requestId === id;
  const valid = (a, b, s) => index(a) && index(b) && present(s) && a + s.length === b;
  let end = 0;
  for (const s of spans) {
    if (!bound(s) || !valid(s.start, s.end, s.text) || s.start < end) return false;
    end = s.end;
  }
  return (
    spans.length > 0 &&
    rules.every(
      (c) =>
        bound(c) &&
        (!Object.hasOwn(c, 'span') || (Array.isArray(c.span) && c.span.length === 2 && valid(c.span[0], c.span[1], c.value)))
    )
  );
}

const seek = '找出|搜罗|寻觅|选取|查找|搜集|收集|寻找|搜寻|搜索|检索|查询|查阅|挑选|筛选|寻求|找|搜';
const verb = new RegExp('^(' + seek + '|设计)(?:出)?');
const passive = /^(?:只|仅|纯|直接)?(?:审|改|校对|校勘|检查|修复|修正|排查|修补|修改|讲解|举例|说明|制作|做|编辑|纠错)/;
const visualNoun = /配色|构图|排版|版式|布局|镜头|视频|分镜|转场|动效|动画效果|插图|配图|图片|参考图|素材|商用图|视觉|网页|封面|海报/;
const textEnd =
  /(?:字|词|句|错|错误|错漏|错处|问题|标点|故障|语法|方案|不当|用语|拼写|语病|说明|标题|字幕|文章|文案|文字|方法|诊断|笔误|歧义|措辞|用词|不通顺)$/;
const medium = /(?:落地页|产品页|网页|首屏|封面|海报|图文|视频|纪录片|专题片|影片|口播|正文插图|正文配图|插图|配图|镜头|分镜|转场)/g;

function maskQuotes(s) {
  let out = '';
  let i = 0;
  while (i < s.length) {
    if (s[i] === '《' || s[i] === '“') {
      const close = s[i] === '《' ? '》' : '”';
      const end = s.indexOf(close, i + 1);
      if (end < 0) return null;
      out += '名'.repeat(end - i + 1);
      i = end + 1;
    } else if (s[i] === '》' || s[i] === '”') {
      return null;
    } else {
      out += s[i++];
    }
  }
  return out;
}
function kindOfMedium(x) {
  return /页|首屏/.test(x) ? 'web' : /插图|配图/.test(x) ? 'article' : /封面|海报|图文/.test(x) ? 'illustration' : 'film';
}
function delivery(s) {
  const masked = maskQuotes(s || '');
  if (!masked || /(?:讲座|教程|课程|工坊|展览|讲义|沙龙|培训课)$/.test(masked)) return '';
  const norm = /图文封面$/.test(masked) ? masked.slice(0, -4) + '封面' : masked;
  const kinds = new Set((norm.match(medium) ?? []).map(kindOfMedium));
  return kinds.size > 1 ? '?' : [...kinds][0] ?? '';
}

const MED_SRC =
  '落地页首屏|产品页首屏|网页首屏|图文封面|口播视频|正文插图|正文配图|落地页|产品页|网页|首屏|封面|海报|图文|视频|纪录片|专题片|影片|口播|插图|配图';
const tailMedRe = new RegExp('^(.*?)(' + MED_SRC + ')$');
const directSplitRe = new RegExp(
  '^((?:.*?(?:' +
    MED_SRC +
    ')))(的?)((?:视觉|配色|构图|排版|版式|布局|动效|动画效果|镜头|转场|分镜)(?:参考|灵感|示例|范例)?|(?:参考|灵感|示例|范例))$'
);

function readDelivery(seg) {
  if (!seg) return null;
  const masked = maskQuotes(seg);
  if (!masked) return { unresolved: true };
  if (/(?:讲座|教程|课程|工坊|展览|讲义|沙龙|培训课)$/.test(masked)) return { kind: '', tuple: ['U', seg] };
  const m = tailMedRe.exec(masked);
  if (!m) return { kind: delivery(seg), tuple: ['U', seg] };
  const med = seg.slice(m[1].length);
  let ownerMasked = m[1];
  let owner = seg.slice(0, m[1].length);
  if (ownerMasked.endsWith('的')) {
    ownerMasked = ownerMasked.slice(0, -1);
    owner = owner.slice(0, -1);
    if (!owner || ownerMasked.endsWith('的')) return { unresolved: true };
  }
  const kind = kindOfMedium(med === '图文封面' ? '封面' : med);
  const otherKinds = new Set((ownerMasked.match(medium) ?? []).map(kindOfMedium));
  if ([...otherKinds].some((k) => k !== kind)) return { unresolved: true };
  return {
    kind,
    med,
    owner,
    carrier: med === '海报' || med === '封面' ? med : undefined,
    tuple: ['M', owner, med],
  };
}
function parseDirectDelivery(raw) {
  const masked = maskQuotes(raw);
  if (!masked) return { unresolved: true };
  const m = directSplitRe.exec(masked);
  if (!m) return null;
  const dLen = m[1].length;
  const cLen = m[2].length;
  const delivSeg = raw.slice(0, dLen);
  const centerSeg = raw.slice(dLen + cLen);
  const d = readDelivery(delivSeg);
  if (!d || d.unresolved || !d.med) return d?.unresolved ? { unresolved: true } : null;
  return { deliv: d, hasCenterDe: cLen > 0, centerSeg, delivSeg };
}

const center = /(?:视觉灵感|视觉参考|参考图|配色|构图|排版|版式|动效|动画效果|镜头|转场|分镜|布局|插图|配图|图片|^图)(?:参考|灵感|示例|范例)?$/;
const qualifier =
  /^(?:一组|一些|几张|一张|一套|几组|几个|一下|些|点|更多|合规|合法|能商用|可商用|实际|充足|留白|简洁|精美|高清|[零一两二三四五六七八九十百\d]+(?:秒|张|组|个|套))+/u;

function bindTarget(useRole, raw, design) {
  const use = useRole?.text || '';
  const useDeliv = use ? readDelivery(use) : null;
  const rawMasked = maskQuotes(raw);
  if (rawMasked === null || (use && maskQuotes(use) === null)) return { unresolved: true };
  const strippedQual = raw.replace(qualifier, '');
  const leadingQual = raw.slice(0, raw.length - strippedQual.length);
  const pdFull = parseDirectDelivery(raw);
  const pdStripped = leadingQual ? parseDirectDelivery(strippedQual) : null;
  const pd = pdFull || pdStripped;
  if (pd?.unresolved || useDeliv?.unresolved) return { unresolved: true };
  return { use, useDeliv, raw, leadingQual, strippedQual, pd, design };
}

function target(raw, use, design, bound) {
  let obj = raw.replace(qualifier, '');
  const maskedObj = maskQuotes(obj);
  if (!obj || maskedObj === null) return '?';
  if (textEnd.test(maskedObj) || /(?:待|需要|应当|必须|要)(?:修复|修改|校对|修正)/.test(maskedObj)) return '';
  if (/(?:说明|标题|文章|文字|字幕|文稿)(?:中|内|里|上|的)|关于.+的/.test(maskedObj)) return '?';
  if (/(?:应当|待办|务必|准备|禁止|跳过|暂缓|不要|不许|不必|不找|无需)/.test(maskedObj)) return '?';
  if (bound?.unresolved) return '?';
  if (!design && bound?.pd) {
    const dKind = bound.pd.deliv.kind;
    if (!dKind || dKind === '?') return '?';
    const cObj = bound.pd.centerSeg.replace(qualifier, '');
    if (!cObj || verb.test(cObj) || negative.test(cObj)) return '?';
    if (passive.test(cObj)) return '';
    if (/(?:素材|商用图)(?:原件)?$/.test(cObj)) return 'assets';
    if (/^(?:参考|灵感|示例|范例)$/.test(cObj)) return dKind;
    if (center.exec(cObj)) return dKind;
    return '?';
  }
  const cut = maskedObj.lastIndexOf('的');
  if (cut >= 0) {
    const topicMasked = maskedObj.slice(0, cut);
    const topicRaw = obj.slice(0, cut);
    if (
      /(?:不要|不找|禁止|跳过|需要|暂缓|尚待|不能|或者|以及)/.test(topicMasked) ||
      /(?:修复|修改|校对|检索|查找|设计|处理)$/.test(topicMasked)
    )
      return '?';
    if (/(?:修改|修复|校对|编辑|诊断|查找|搜索|检索|处理|设计)(?:网页|镜头|封面|海报|视频|首屏|标题|插图|字幕)/.test(topicMasked))
      return '';
    if (/^(?:网页|首屏|落地页|产品页|封面|海报|视频|影片|口播|插图|配图)$/.test(topicMasked)) use = topicRaw;
    obj = obj.slice(cut + 1).replace(qualifier, '');
  }
  if (!obj || verb.test(obj) || negative.test(obj)) return '?';
  if (passive.test(obj)) return '';
  if (design) return /(?:转场|分镜|镜头)$/.test(obj) && !/(?:说明|错误|问题|修复|校对)/.test(obj) ? 'film' : '';
  if (/(?:素材|商用图)(?:原件)?$/.test(obj)) return 'assets';
  const directKind = delivery(obj);
  if (directKind === '?') return '?';
  const uKind = bound?.useDeliv && !bound.useDeliv.unresolved ? bound.useDeliv.kind : delivery(use);
  if (uKind === '?') return '?';
  const kind = directKind || uKind;
  const m = center.exec(obj);
  if (!m) {
    if (/^(?:参考|灵感|示例|范例)$/.test(obj)) return kind;
    if (/(?:页|首屏|封面|海报|视频|口播|影片|图文)(?:参考|灵感|示例|范例)$/.test(obj)) return kind;
    if (/^(?:网页|封面|海报|首屏|落地页|产品页|视频|口播|图文)$/.test(obj)) return '';
    return visualNoun.test(obj) ? '?' : '';
  }
  const pref = obj.slice(0, m.index);
  if (pref && !/(?:网页|首屏|落地页|产品页|海报|封面|视频|影片|口播|图文|插图|配图|正文|留白|分镜|镜头|转场)$/.test(pref))
    return '?';
  return kind || 'reference';
}

const negator = '跳过|无需|不要|不用|拒绝|禁止|停用|暂缓|别|不必|不再|不';
const modifier = '再|去|先|继续|马上|专门|另外|额外|特意|帮我|单独';
const negative = new RegExp('^(?:' + negator + ')');
const adverbs = new RegExp('^(?:' + modifier + ')+');
const role = (text, start) => ({ text, start, end: start + text.length });

function prefix(text, start) {
  let rest = text.replace(adverbs, '');
  const no = negative.exec(rest)?.[0];
  const denial = no && role(no, start + text.length - rest.length);
  if (no) rest = rest.slice(no.length).replace(adverbs, '');
  rest = rest.replace(/^进行(?=检索|搜索|查询|查阅|筛选|搜集|收集)/, '');
  const phrase = role(text.slice(0, text.length - rest.length), start);
  return { rest, denial, phrase };
}

const verbBoundary = new RegExp(seek + '|设计');
const nominal = /(?:展|节|会|课程|讲座|教程|工坊|沙龙|主题|项目|活动|讲义|专题|》|”)(?:海报|封面|网页|视频)?$/;
const dangling = new RegExp('(?:' + negator + ')$');
const stray = new RegExp('(?:' + negator.split('|').filter((x) => x.length > 1).join('|') + '|别再)');

function unbound(use) {
  if (/(?:不是|并非|不能|如果|假如|倘若|除非|或者|还是|做|使用|进行)$/.test(use)) return true;
  const plain = use.replace(/《[^》]*》|“[^”]*”/g, '名');
  if (/(?:如果|假如|倘若|除非|不是不|并非不)/.test(plain)) return true;
  if (/(?:页|海报|封面|首屏|视频|插图|配图|口播)(?:不|别|要|做|使用|进行)/.test(plain)) return true;
  return dangling.test(plain) || (!nominal.test(plain) && stray.test(plain.slice(1)));
}

function relation(text, start) {
  const lead = prefix(text, start);
  let s = lead.rest;
  const need = s.startsWith('需要');
  if (need) s = s.slice(2);
  const offset = start + text.length - s.length;
  if (!/^[给为]/.test(s)) return { ...lead, rest: s, need };
  let pending = null;
  let skipUntil = 0;
  for (let i = 1; i < s.length; i++) {
    if (s[i] === '《' || s[i] === '“') {
      const end = s.indexOf(s[i] === '《' ? '》' : '”', i + 1);
      if (end < 0) return null;
      i = end;
      continue;
    }
    const tail = prefix(s.slice(i), offset + i);
    const v = verb.exec(tail.rest);
    if (!v) {
      if (i > 1 && i >= skipUntil && tail.denial) {
        const usePre = s.slice(1, i);
        if (usePre.replace(adverbs, '').length > 0) {
          if (lead.denial) return null;
          if (!pending) pending = { i, denial: tail.denial, phraseEnd: tail.phrase.end };
          else if (tail.denial.start !== pending.denial.start || tail.denial.end !== pending.denial.end) return null;
          skipUntil = tail.phrase.end - offset;
        }
      }
      continue;
    }
    if (pending) {
      const recheck = prefix(s.slice(pending.i), offset + pending.i);
      const rv = verb.exec(recheck.rest);
      if (!rv || !recheck.denial || recheck.denial.start !== pending.denial.start || recheck.rest !== tail.rest) return null;
    }
    const use = s.slice(1, i);
    const object = tail.rest.slice(v[0].length);
    const next = verbBoundary.exec(object);
    if (next && !tail.denial && !pending && nominal.test(object.slice(0, next.index))) {
      i += tail.phrase.text.length + v[0].length - 1;
      continue;
    }
    if (!use || (lead.denial && tail.denial) || unbound(use)) return null;
    return {
      rest: tail.rest,
      need,
      use: role(use, offset + 1),
      denial: tail.denial || lead.denial,
      phrase: tail.phrase,
      lead: lead.phrase,
    };
  }
  if (pending) return null;
  return { ...lead, rest: s, need };
}

function scope(bound) {
  const { use, useDeliv, raw, leadingQual, pd } = bound;
  if (!pd) {
    const uKey = useDeliv && !useDeliv.unresolved ? useDeliv.tuple : use ? ['U', use] : null;
    return { delivery: uKey ? JSON.stringify([uKey]) : '', object: raw };
  }
  const dTuple = leadingQual && !raw.startsWith(pd.delivSeg) ? ['Q', leadingQual, pd.deliv.tuple] : pd.deliv.tuple;
  const seq = useDeliv && !useDeliv.unresolved ? [useDeliv.tuple, dTuple] : [dTuple];
  const delivMasked = maskQuotes(pd.delivSeg) || '';
  const ownerMasked = maskQuotes(pd.deliv.owner || '') || '';
  const aspect =
    !use &&
    !leadingQual &&
    /^(?:配色|构图|排版|版式|布局|动效|动画效果)参考$/.test(pd.centerSeg) &&
    !/(?:版|第|局部|部位|分别|不同|另|[张套组])/.test(delivMasked) &&
    !ownerMasked.includes('的') &&
    !qualifier.test(pd.delivSeg);
  return { delivery: JSON.stringify(seq), object: pd.centerSeg, aspect };
}

function conflict(actions, mixed) {
  const first = actions[0];
  if (!first) return false;
  if (actions.some((x) => x.kind !== first.kind || x.family !== first.family)) return true;
  const carriers = new Set(actions.map((x) => x.carrier).filter(Boolean));
  if (carriers.size > 1) return true;
  if (actions.some((x) => new Set(x.targets.map((t) => t.delivery).filter(Boolean)).size > 1)) return true;
  const whole = (x) => x.targets.map((t) => JSON.stringify([t.delivery, t.object])).sort();
  const key = JSON.stringify(whole(first));
  if (actions.every((x) => JSON.stringify(whole(x)) === key)) return false;
  const targets = actions.flatMap((x) => x.targets);
  if (targets.some((t) => t.delivery !== targets[0].delivery)) return true;
  if (!mixed) return false;
  return !actions.every((x) => x.targets.length === 1 && x.targets[0].aspect);
}

function splitTopConjunction(object) {
  const masked = maskQuotes(object);
  if (!masked) return [object];
  const conjunction = /和|与|、|以及|并且/g;
  const firstDe = masked.indexOf('的');
  const topic = firstDe >= 0 ? masked.slice(0, firstDe) : '';
  if (firstDe >= 0 && conjunction.test(topic) && !visualNoun.test(topic)) return [object];
  conjunction.lastIndex = 0;
  const parts = [];
  let last = 0;
  let m;
  while ((m = conjunction.exec(masked)) !== null) {
    parts.push(object.slice(last, m.index));
    last = m.index + m[0].length;
  }
  parts.push(object.slice(last));
  return parts;
}

function clause(part, start) {
  let s = part.replace(/^(?:但(?:是)?|不过|然而|然后|并且|请|麻烦|帮我|帮忙|想要|想|先)+/, '');
  if (
    /^(?:还是)?(?:算了(?:吧)?(?:[，,\s]*(?:(?:不(?:用|要|再)?|别)(?:找|查|查找|搜|搜索|检索|看)(?:了)?|取消(?:吧|了)?))?|取消(?:吧|了)?|就当我没说|当我没说|(?:不(?:用|要|再)?|别)(?:找|查|查找|搜|搜索|检索)了)$/.test(
      s
    )
  )
    return { deny: true, withdraw: true };
  if (/^(?:如果|倘若|假如|若|不是不|并非不|不要不|不能不|除非)|(?:那个|这个|它).*不要|或者|还是/.test(s))
    return { kind: '?' };
  if (/^(?:不要|不|不用|无需|别|禁止)(?:联网|上网|外查|低(?:清|质)图|太密|太拥挤|拥挤|复杂转场)$/.test(s))
    return { limit: part };
  if (/^(?:不要|无需|别|不|暂缓)查(?:参考|图|视觉参考|视觉灵感)?$/.test(s)) return { deny: true };
  if (/^(?:查找|检索|搜索|找图|参考|视觉参考|视觉灵感)(?:先)?(?:暂缓|跳过|停止|取消|禁止)$/.test(s)) return { deny: true };
  const rel = relation(s, start + part.length - s.length);
  if (!rel) return { kind: '?' };
  s = rel.rest;
  const { need } = rel;
  const deny = !!rel.denial;
  const use = rel.use?.text || '';
  if (negative.test(s) || /(?:那个|这个|它|另一张|分别指)/.test(use)) return { kind: '?' };
  if (passive.test(s) || (!use && /^(?:给|为).+(?:修复|修改|校对)/.test(s))) return {};
  const front = /^(?:把|将)(.+?)(?:给我)?(找出|搜集|找|查找|收集)$/.exec(s);
  const action = verb.exec(s);
  if (!front && !action && !need && !deny) {
    if (/^(?:封面|海报|网页|视频|插图|正文|配色|排版|动效|构图|视觉|镜头|分镜|转场|版式|布局)/.test(s)) return {};
    return visualNoun.test(s) ? { kind: '?' } : {};
  }
  const object = front ? front[1] : s.slice(action?.[0].length ?? 0);
  if (need && !action && !front && !/(?:灵感|参考|参考图|示例|范例|素材|商用图)$/.test(object)) return {};
  if (deny && !action && !front && !visualNoun.test(object) && object !== '参考') return { kind: '?' };
  if (
    deny &&
    (!object ||
      /^(?:低质|低清|模糊|高清)图$/.test(object) ||
      (!use && /^(?:参考|检索|视觉参考|找图|素材搜索|视觉灵感)$/.test(object)))
  )
    return { deny: true, rel };
  if (!object) return {};
  if (/^(?:那个|这个|它|另一张)/.test(object)) return { kind: '?' };
  const maskedObject = maskQuotes(object);
  if (maskedObject === null) return { kind: '?' };
  const parts = splitTopConjunction(object);
  if (parts.some((x) => !x) || /(?:或|二选一)/.test(maskedObject)) return { kind: '?' };
  const design = action?.[1] === '设计';
  const offset = start + part.length - s.length;
  const predicate = front ? role(front[2], offset + s.length - front[2].length) : role(action?.[0] ?? '', offset);
  let cursor = 0;
  const targets = parts.map((raw) => {
    const i = object.indexOf(raw, cursor);
    cursor = i + raw.length;
    const range = role(raw, offset + (front ? 1 : predicate.text.length) + i);
    const bound = bindTarget(rel.use, raw, design);
    const kind = target(raw, use, design, bound);
    const tCarrier =
      bound.pd?.deliv?.carrier || (maskQuotes(raw.slice((maskQuotes(raw) || '').lastIndexOf('的') + 1)) || '').match(/海报|封面/)?.[0];
    return { ...scope(bound), range, kind, carrier: tCarrier };
  });
  const kinds = targets.map((t) => t.kind);
  if (kinds.includes('?') || (kinds.includes('') && kinds.some(Boolean))) return { kind: '?' };
  const explicit = new Set(kinds.filter((k) => k && k !== 'reference'));
  if (explicit.size > 1 || (explicit.has('assets') && kinds.includes('reference'))) return { kind: '?' };
  const kind = [...explicit][0] || kinds[0];
  if (!kind) return {};
  const tCarriers = kind === 'illustration' ? targets.map((t) => t.carrier).filter(Boolean) : [];
  const uCarrier = rel.use ? readDelivery(use)?.carrier : undefined;
  const allCarriers = [...tCarriers, ...(uCarrier && !tCarriers.length ? [uCarrier] : [])];
  if (new Set(tCarriers).size > 1) return { kind: '?' };
  const limit = maskedObject.match(/(?:不拥挤|不要太密|不联网)(?=的)/)?.[0];
  return { kind, deny, limit, targets, rel, predicate, family: design ? 'design' : 'seek', carrier: allCarriers[0] };
}

export function evaluate(input) {
  const base = { stageId: 'visual-reference', label: stageLabel };
  const skip = (skipKind, reason) => ({ ...base, skipped: true, skipKind, reason });
  const tool = () => skip('tool', '工具已禁用或不在限选范围');
  let safe;
  try {
    safe = inspect(input, base);
  } catch {
    return skip('ambiguous', '请求结构不可读');
  }
  const { spans, rules, issues, allowed } = safe;
  if (!validEvidence(base.requestId, spans, rules)) return skip('ambiguous', '证据跨度无效');
  if (issues.length) return skip('ambiguous', '请求范围待确认');
  if (rules.some((c) => c.kind === 'visual_deny' && present(c.value)))
    return skip('action', '本请求明确跳过视觉参考，保留原任务');
  if (rules.some((c) => !['quality_constraint', 'source_constraint', 'usage_constraint'].includes(c.kind) || !present(c.value)))
    return skip('ambiguous', '限制对象待确认');
  if (!allowed(visual)) return tool();
  const matches = [];
  const actions = [];
  const cancellations = [];
  const limits = new Set(rules.map((c) => c.value));
  let unknown = false;
  for (const span of spans) {
    const { text, start, end } = span;
    const stack = [];
    const units = [];
    let localActions = 0;
    for (const m of text.matchAll(/[^，,。；;！!?？（）()]+|[（）()]/g)) {
      const mark = m[0];
      if (/^[（(]$/.test(mark)) {
        stack.push({ open: role(mark, start + m.index), owner: units.at(-1) });
        continue;
      }
      if (/^[）)]$/.test(mark)) {
        const pair = stack.pop();
        if (!pair || pair.open.text !== (mark === '）' ? '（' : '(')) unknown = true;
        else pair.close = role(mark, start + m.index);
        continue;
      }
      const value = mark.trim();
      if (!value) continue;
      const left = start + m.index + mark.indexOf(value);
      const u = { ...clause(value, left), range: role(value, left), span, pair: stack.at(-1) };
      if (u.limit) limits.add(u.limit);
      if (u.kind === '?') unknown = true;
      else if (u.targets) {
        actions.push(u);
        localActions++;
        if (!u.deny) matches.push({ kind: u.kind, start, end, text });
      } else if (u.deny) {
        const owner = u.pair ? u.pair.owner : units.at(-1);
        if (
          !u.rel?.use &&
          owner?.targets?.length === 1 &&
          owner.family === 'seek' &&
          localActions === 1 &&
          (u.withdraw ||
            /(?:检索|查找|搜索|查参考|查视觉参考|查图|找图|视觉灵感|视觉参考|参考)(?:先)?(?:暂缓|跳过|停止|取消|禁止)?$/.test(value))
        )
          u.owner = owner;
        cancellations.push(u);
      }
      units.push(u);
    }
    if (stack.length) unknown = true;
  }
  const banned = cancellations.length > 0 || actions.some((x) => x.deny);
  if (unknown || (matches.length && cancellations.some((x) => !x.owner)) || conflict(actions, banned && matches.length))
    return skip('ambiguous', '多个视觉交付物或作用范围待确认');
  if (banned) return skip('action', '本项不检索视觉参考');
  if (!matches.length) return skip('inactive', '无明确视觉参考动作');
  const kind = matches[0].kind;
  const orderedSkills = [...sequences[kind]];
  const prerequisiteSkills = orderedSkills.slice(0, orderedSkills.indexOf(visual));
  const stageId = 'visual-' + (kind === 'article' ? 'illustration' : kind);
  if (!prerequisiteSkills.every(allowed)) return { ...skip('prerequisite', '必要前置受限，不改判独立参考'), stageId };
  if (!orderedSkills.every(allowed)) return tool();
  return {
    ...base,
    stageId,
    orderedSkills,
    prerequisiteSkills,
    supersedesChainIds: [],
    evidenceSpans: matches
      .filter((m, i) => i === 0 || m.start !== matches[i - 1].start)
      .map(({ start, end, text }) => ({ start, end, text })),
    reason: kind === 'assets' ? '查找素材，交付前须逐件核验授权' : '按交付物提供视觉参考建议',
    guidance: ['仅建议，不外查、不授权、不执行，交回原流程', ...limits].join('。'),
  };
}
export default Object.freeze({ id: 'visual-inspiration-stage', managedSkills: Object.freeze([visual]), evaluate });
