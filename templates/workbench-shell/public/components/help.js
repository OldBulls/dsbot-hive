/**
 * 说明气泡（通用组件层）
 * - 支持 registerHelp / registerHelpBatch / hasHelp / openHelpDialog / helpButton / renderTitleWithHelp
 * - 零外链、零平台硬编码、原生 <dialog> 动画关闭
 */
import { el } from './dom.js';
import { openModalDialog, closeDialogWithAnimation } from './dialog.js';

export const HELP_COPY = {
  worksKpis: {
    title: '这几条计数怎么算的',
    sections: [
      ['待修红灯', '只统计还没发布的稿子（草稿中、待发、草稿就绪、定时中）。已上线的红灯不进这里，会转「复盘留档」。'],
      ['待发 / 定时中', '已写完等你去平台点发布的是「待发」；设了定时发布的是「定时中」。'],
      ['已上线', '平台已经发出去的作品，包含合规正常的和进了留档的。'],
      ['复盘留档', '已上线历史红灯或被台账更新自动软归档的无成稿旧占位：不占待修红灯、不计入逾期、不计入排期与「全部」，随时可在留档页查看或移回列表。'],
      ['全部', '当前所有常规未归档作品（不含已转入「复盘留档」的历史或旧占位记录）。'],
      ['台账删行保护', '台账同步仅自动软归档「未发布、未派单、未改写、无正文/视频成稿素材」的草稿或选题占位；已有成稿素材、已进待发/定时或已人工修改的真实作品即使从台账删行也不会自动归档。'],
    ],
  },
  automationPanel: {
    title: '自动化调度在干什么',
    sections: [
      ['顺序', '每次巡检固定跑：台账导入 → 24h/72h 取样 → 72h 复盘回流 → 归档与降噪 → 写审计。'],
      ['什么时候跑', '每 60 秒按「发布时间」算到期，不靠发布那一刻挂定时器，所以服务重启也不会丢。'],
      ['四个数字', '下次检查是下一次巡检时间；上次耗时是上一轮跑完用了多久；补发队列是写知识库失败、正在退避重试的条数；上线后观察是黄灯作品到期降噪后的数量。'],
      ['知识库状态', '正常表示最近一次写入成功；启动观察中 / AI 恢复中是暂时的，恢复后自动回到正常。'],
      ['上次执行明细', '检查是这一轮扫到的作品数；24h/72h 取样是落库的里程碑数；复盘卡是排进回流队列的卡数；归档是自动归入复盘留档的数量；降噪是黄灯到期转「上线后观察」的数量。'],
      ['台账对账', '每次导入台账与跨日巡检后，仅凭无歧义强证据（精确标题、平台引用或可唯一归属的素材指纹，且台账发布日不早于计划日）自动标为已发布，模糊、多候选或顺延改期仅展示对账建议与候选原因待人工确认；凡就绪/待发/定时（ready/awaiting_publish/scheduled）、带任一成稿/封面/章节/附件素材、已派单、已改写及手工稿一律硬保护不作废，过往缺账仅标「待核缺账」并继续保留逾期提醒；仅当无解析坏行、无在产保护且存在同槽位已发布替代或明确结构化取消标记时，才自动作废旧占位。'],
      ['错过补跑', '停机期间错过的会补；但超过 7 天的取样点没意义，会标记过期留痕、不伪造数据。'],
    ],
  },
  spotWatch: {
    title: '点名看片怎么用',
    sections: [
      ['直接贴链接', '把各大视频或播客平台的分享链接粘进输入框，点「点名深看」，它会进深度看片队列并自动入库。'],
      ['去弹药库挑', '不知道看哪条就点「去选题弹药库」，那边有收藏夹同步来的候选视频，挑一条再回来贴链接。'],
      ['复制口令', '「复制 AI 点名口令」是给主助理用的：把口令连同链接发给它，让它帮你走完整流程。'],
      ['排队在哪看', '提交后卡片下方会出现一行提示，告诉你已排队或失败原因；队列进度在「通道与运维」的其它面板里。'],
    ],
  },
  mediaIngest: {
    title: '全网音视频一键入库说明',
    sections: [
      ['支持平台与示例格式', '支持主流视频平台、播客及常见公开视频网页的链接或分享全文，直接粘贴后点击入库即可。'],
      ['低耗提取机制', '优先提取原生字幕与纯音频转写，低耗快速归档到知识库；需要看画面时可勾选「入库后立即深度看片」。'],
      ['境外站点前提', '提取境外站点音视频时，需本机开启代理网络，否则会请求超时。'],
    ],
  },
  editLock: {
    title: '「已过审锁窗」是什么意思',
    sections: [
      ['是什么', '平台已经审核通过，内容窗口锁死了。'],
      ['为什么要锁', '再编辑会触发二次审核，有掉流量、被限流的风险，所以默认只读不改。'],
      ['AI 会做什么', '自动把它当记录态保留，不生成修稿任务、不催你处理。'],
      ['需要你做什么', '一般什么都不用做；真要改，等下次同题重做。'],
    ],
  },
  reviewArchive: {
    title: '「复盘留档」是什么',
    sections: [
      ['是什么', '已上线作品的记录态，不是报错。'],
      ['什么时候进', '发布后合规仍判红、平台已过审锁窗，或台账中移除的未发布无成稿旧占位（idea/drafting、无正文/视频素材、未派单未改写）会自动软归档进来；已有成稿素材或进入待发/定时的真实作品不会因台账删行被自动归档。'],
      ['AI 会做什么', '不再占用待修红灯、不进待发逾期与近期排期（已上线历史留档仍保留在日历/排期历史中），复盘卡照常回流知识库。'],
      ['需要你做什么', '通常不用动；需要重做同题时当参考资料看即可。'],
    ],
  },
  heroStatus: {
    title: '这张状态卡怎么判定',
    sections: [
      ['怎么算', '看今天有没有待发红灯、知识库是否在线、有没有离线补发积压。'],
      ['AI 自动处理', '能自愈的都标「AI 正在跟进」，恢复后自动核销，不用你点。'],
      ['需要你做什么', '只有扫码、点发布、人工风控确认这类才需要你亲自上。'],
    ],
  },
};

const HELP_COPY_MAP = new Map(Object.entries(HELP_COPY));
let lastHelpTrigger = null;

export function registerHelp(key, spec) {
  if (!key || !spec || typeof spec !== 'object') return;
  const normalized = {
    title: String(spec.title || '说明'),
    sections: Array.isArray(spec.sections) ? spec.sections.map((s) => [String(s[0] ?? ''), String(s[1] ?? '')]) : [],
  };
  HELP_COPY_MAP.set(String(key), normalized);
  HELP_COPY[String(key)] = normalized;
}

export function hasHelp(key) {
  return HELP_COPY_MAP.has(String(key));
}

export function registerHelpBatch(map) {
  for (const [key, spec] of Object.entries(map || {})) registerHelp(key, spec);
}

export function openHelpDialog(key, trigger = null) {
  const spec = HELP_COPY_MAP.get(String(key));
  if (!spec) return null;
  if (trigger) lastHelpTrigger = trigger;
  const dlg = el('dialog', { class: 'help-dialog', 'aria-labelledby': 'help-title' });
  const close = () => {
    closeDialogWithAnimation(dlg, {
      remove: true,
      onClosed: () => {
        if (lastHelpTrigger && typeof lastHelpTrigger.focus === 'function') lastHelpTrigger.focus();
      },
    });
  };
  const body = el('div', { class: 'help-body' }, [
    el('h3', { class: 'help-title', id: 'help-title', text: spec.title }),
    el(
      'div',
      { class: 'help-sections' },
      spec.sections.map(([head, text]) =>
        el('div', { class: 'help-sec' }, [
          el('strong', { class: 'help-sec-head', text: head }),
          el('p', { class: 'help-sec-text', text }),
        ])
      )
    ),
    el('button', { class: 'btn btn-sm help-ok', type: 'button', text: '知道了', onClick: close }),
  ]);
  dlg.appendChild(body);
  dlg.addEventListener('cancel', (ev) => {
    ev.preventDefault();
    close();
  });
  dlg.addEventListener('click', (ev) => {
    if (ev.target === dlg) close();
  });
  document.body.appendChild(dlg);
  openModalDialog(dlg);
  return dlg;
}

export function helpButton(key, label = '查看说明') {
  return el('button', {
    class: 'help-btn',
    type: 'button',
    'aria-label': label,
    'aria-haspopup': 'dialog',
    text: '?',
    onClick: (ev) => {
      ev.stopPropagation();
      lastHelpTrigger = ev.currentTarget || null;
      openHelpDialog(key, lastHelpTrigger);
    },
  });
}

export function renderTitleWithHelp({
  text = '',
  helpKey = '',
  helpLabel = '查看说明',
  tag = 'h3',
  className = 'panel-title',
} = {}) {
  const row = el('div', 'help-title-row');
  const title = el(tag, `help-title-block${className ? ' ' + className : ''}`, [el('span', { text })]);
  if (helpKey) {
    const btn = el('button', {
      class: 'help-trigger help-trigger-inline',
      type: 'button',
      text: '?',
      attrs: { 'aria-label': helpLabel, title: helpLabel, 'aria-haspopup': 'dialog' },
    });
    btn.addEventListener('click', (ev) => {
      ev.stopPropagation();
      lastHelpTrigger = btn;
      openHelpDialog(helpKey, btn);
    });
    title.appendChild(btn);
  }
  row.appendChild(title);
  return row;
}
