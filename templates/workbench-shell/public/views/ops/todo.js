/**
 * 运维 · 提醒中心与自动化调度卡片（views/ops/todo.js）
 */
import { el } from '../../components/dom.js';
import { showToast } from '../../components/toast.js';
import { helpButton } from '../../components/help.js';
import { scrollAnchorIntoView, renderPager } from '../../components/pager.js';
import { fmtTime, fmtHHMM, kbRecoveryLabel } from '../../components/format.js';
import { makeIconTile } from '../../components/viz.js';
import { state, withBusyButton, navigateTarget, renderRoute } from '../../components/api.js';

export function buildAttentionCenterCard(att) {
  const card = el('article', { class: 'panel att-center-card', id: 'card-alerts' });

  if (!att) {
    card.appendChild(
      el('div', { class: 'ph' }, [
        el('div', { class: 'flex-row' }, [
          makeIconTile('alert', 'coral', 'sm'),
          el('h3', { text: '提醒中心' }),
        ]),
        el('span', { class: 'light lamp-red', text: '读取失败' }),
      ])
    );
    card.appendChild(
      el('button', {
        class: 'btn btn-sm',
        type: 'button',
        text: '点此重试',
        onClick: (ev) =>
          withBusyButton(ev.currentTarget, '重试中…', async () => {
            await renderRoute({ preserveScroll: true });
            showToast('已重新加载状态');
          }),
      })
    );
    return card;
  }

  const humanList = Array.isArray(att.human) ? att.human : [];
  const autoList = Array.isArray(att.auto) ? att.auto : [];
  const resolved24h = Array.isArray(att.resolved_24h) ? att.resolved_24h : [];
  const resolvedCnt = Number(att.resolved_24h_count || resolved24h.length || 0);
  const nextCheckStr = att.next_check_at ? fmtHHMM(att.next_check_at) : '10 分钟内';

  card.appendChild(
    el('div', { class: 'ph' }, [
      el('div', { class: 'flex-row' }, [
        makeIconTile(humanList.length > 0 ? 'alert' : 'shield', humanList.length > 0 ? 'coral' : 'mint', 'sm'),
        el('div', null, [
          el('h3', { text: '提醒中心' }),
          el('div', {
            class: 'muted',
            text:
              humanList.length > 0
                ? `有 ${humanList.length} 项必须你亲自处理；其余后台问题全部由 AI 定时自愈并在恢复后自动核销`
                : '当前零真人卡点；凡可由 AI / 系统自动修复的项均静默跟进、自动核销，绝不打扰',
          }),
        ]),
      ]),
      el('span', {
        class: `light ${humanList.length > 0 ? 'lamp-red' : 'lamp-green'}`,
        text: humanList.length > 0 ? `需你处理 ${humanList.length} 项` : autoList.length > 0 ? `AI 自动处理中 ${autoList.length}` : '全部清零',
      }),
    ])
  );

  // Section 1: Must-act human items (ONLY this tier gets CTA & strong signal)
  const humanSec = el('div', { class: 'att-section att-section-human', id: 'att-sec-human' }, [
    el('div', { class: 'att-sec-head' }, [
      el('strong', { text: `需要你处理（${humanList.length}）` }),
      el('span', { class: 'muted', text: '仅展示需真人介入的卡点，完成后自动核销' }),
    ]),
  ]);
  if (humanList.length === 0) {
    humanSec.appendChild(
      el('div', { class: 'att-clear-box', text: '目前没有需要你动手处理的卡点，安心推进内容即可。' })
    );
  } else {
    humanSec.appendChild(
      el(
        'div',
        { class: 'stack' },
        humanList.map((item) => {
          const metaChips = [];
          if (item.escalated) {
            metaChips.push(el('span', { class: 'chip chip-red', text: '超 24h 升级' }));
          }
          if (item.occurrences > 1) {
            metaChips.push(el('span', { class: 'chip chip-muted', text: `累计 ${item.occurrences} 次` }));
          }
          return el('div', { class: 'row-item att-human-row' }, [
            el('div', { class: 'att-human-title', text: item.title_zh }),
            metaChips.length ? el('div', { class: 'att-human-chips' }, metaChips) : null,
            el('div', { class: 'muted att-human-detail', text: item.detail_zh || item.action_zh }),
            el('div', { class: 'att-human-actions' }, [
              el('button', {
                class: 'btn btn-sm btn-coral att-human-cta',
                type: 'button',
                text: item.cta_label_zh || '去处理',
                onClick: () => navigateTarget(item.target || '#/ops'),
              }),
            ]),
          ]);
        })
      )
    );
  }
  card.appendChild(humanSec);

  // Section 2: AI / System Auto-Healing items (NO red dot, NO ack button, local pagination without scroll jump!)
  const autoSec = el('div', { class: 'att-section att-section-auto', id: 'att-sec-auto' });
  const autoListHost = el('div', { class: 'stack' });
  const autoPagerHost = el('div', { class: 'ops-pager-slot' });

  const renderAutoPage = () => {
    autoListHost.replaceChildren();
    autoPagerHost.replaceChildren();
    if (autoList.length === 0) {
      autoListHost.appendChild(el('div', { class: 'muted', text: '当前无后台自动修复项。' }));
      return;
    }
    const pg = state.pagers.opsAuto;
    const totalPages = Math.max(1, Math.ceil(autoList.length / pg.pageSize));
    if (pg.page > totalPages) pg.page = totalPages;
    if (pg.page < 1) pg.page = 1;
    const slice = autoList.slice((pg.page - 1) * pg.pageSize, pg.page * pg.pageSize);
    for (const item of slice) {
      autoListHost.appendChild(
        el('div', { class: 'row-item att-auto-row' }, [
          el('div', { class: 'att-auto-title' }, [
            el('strong', { text: item.title_zh }),
            el('span', { class: 'att-auto-state', text: 'AI 处理中' }),
          ]),
          item.occurrences > 1
            ? el('div', { class: 'att-auto-chips' }, [
                el('span', { class: 'chip chip-muted', text: `合并 ${item.occurrences} 次` }),
              ])
            : null,
          el('div', {
            class: 'att-auto-detail',
            text: `${fmtTime(item.last_seen_at || item.created_at)} · ${item.action_zh || 'AI / 系统会自动处理，无需操作'}`,
          }),
        ])
      );
    }
    const pagerNode = renderPager({
      total: autoList.length,
      page: pg.page,
      pageSize: pg.pageSize,
      pageSizeOptions: [10, 20, 50],
      id: 'pager-alerts',
      scrollTarget: autoSec,
      onChange: ({ page, pageSize, scrollTarget }) => {
        state.pagers.opsAuto.page = page;
        state.pagers.opsAuto.pageSize = pageSize;
        renderAutoPage();
        scrollAnchorIntoView(scrollTarget);
      },
    });
    if (pagerNode) autoPagerHost.appendChild(pagerNode);
  };

  autoSec.appendChild(
    el('div', { class: 'att-sec-head' }, [
      el('strong', { text: `AI 正在处理 · 无需操作（${autoList.length}）` }),
      el('span', { class: 'muted', text: `恢复后自动核销 · 下次巡检 ${nextCheckStr}` }),
    ])
  );
  autoSec.appendChild(autoListHost);
  autoSec.appendChild(autoPagerHost);
  renderAutoPage();
  card.appendChild(autoSec);

  // Section 3: Collapsible auto-resolved in last 24h (uses unified renderPager)
  if (resolvedCnt > 0) {
    const resolvedFold = el('details', { class: 'att-resolved-fold mt-12', id: 'att-sec-resolved' }, [
      el('summary', { text: `最近 24 小时已自动处理并核销 ${resolvedCnt} 条 ▾` }),
    ]);
    if (resolved24h.length) {
      const resListHost = el('div', { class: 'stack mt-8' });
      const resPagerHost = el('div', { class: 'ops-pager-slot' });
      const renderResolvedPage = () => {
        resListHost.replaceChildren();
        resPagerHost.replaceChildren();
        const pg = state.pagers.opsResolved;
        const totalPages = Math.max(1, Math.ceil(resolved24h.length / pg.pageSize));
        if (pg.page > totalPages) pg.page = totalPages;
        if (pg.page < 1) pg.page = 1;
        const slice = resolved24h.slice((pg.page - 1) * pg.pageSize, pg.page * pg.pageSize);
        for (const r of slice) {
          resListHost.appendChild(
            el('div', { class: 'row-item att-resolved-row' }, [
              el('div', { class: 'ops-row-body' }, [
                el('strong', { text: r.title_zh }),
                el('div', { class: 'muted', text: `${fmtTime(r.acked_at)} · ${r.resolve_note}` }),
              ]),
              el('span', { class: 'chip chip-green', text: '已自动核销' }),
            ])
          );
        }
        const pagerNode = renderPager({
          total: resolved24h.length,
          page: pg.page,
          pageSize: pg.pageSize,
          pageSizeOptions: [10, 20, 50],
          id: 'pager-resolved-24h',
          scrollTarget: resolvedFold,
          onChange: ({ page, pageSize, scrollTarget }) => {
            state.pagers.opsResolved.page = page;
            state.pagers.opsResolved.pageSize = pageSize;
            renderResolvedPage();
            scrollAnchorIntoView(scrollTarget);
          },
        });
        if (pagerNode) resPagerHost.appendChild(pagerNode);
      };
      renderResolvedPage();
      resolvedFold.appendChild(resListHost);
      resolvedFold.appendChild(resPagerHost);
    } else {
      resolvedFold.appendChild(el('div', { class: 'muted mt-8', text: `过去 24 小时共自动核销 ${resolvedCnt} 条提醒。` }));
    }
    card.appendChild(resolvedFold);
  }

  return card;
}

// 只读「自动化调度」独立卡（归属引擎段，与知识库引擎卡同级，30 秒轮询原地更新）
export function buildAutomationCard(auto) {
  if (!auto) return null;
  const nextText = auto.next_run_at ? fmtHHMM(auto.next_run_at) : '—';
  const counts = auto.last_counts || {};
  const kbLabel = kbRecoveryLabel(auto.kb_recovery);
  const kbWarn = kbLabel !== '正常';
  const chipsRow = el('div', { class: 'vm-auto-chips', id: 'auto-chips' });
  if (!auto.last_run_at) {
    chipsRow.appendChild(el('span', { class: 'vm-auto-chip', text: '尚未执行过' }));
  } else {
    const pairs = [
      ['检查', counts.checked ?? 0],
      ['24h 取样', counts.sampled24 ?? 0],
      ['72h 取样', counts.sampled72 ?? 0],
      ['复盘卡', counts.retroQueued ?? 0],
      ['归档', counts.archived ?? 0],
      ['降噪', counts.observing ?? 0],
    ];
    for (const [label, value] of pairs) {
      chipsRow.appendChild(el('span', { class: 'vm-auto-chip', text: `${label} ${value}` }));
    }
  }
  const rec = auto.ledger_reconcile || null;
  const recChipsRow = el('div', { class: 'vm-auto-chips', id: 'auto-reconcile-chips' });
  if (!rec || !rec.ran_at) {
    recChipsRow.appendChild(el('span', { class: 'vm-auto-chip', text: '台账对账 · 尚未执行' }));
  } else {
    const recPairs = [
      [`台账对账 ${fmtTime(rec.ran_at)}`, ''],
      ['检查', rec.checked ?? 0],
      ['转已发', rec.updated ?? 0],
      ['作废', rec.voided ?? 0],
      ['待核缺账', rec.ledger_missing ?? 0],
    ];
    if (Number(rec.suggested || 0) > 0) recPairs.push(['疑似已发', rec.suggested]);
    if (rec.void_blocked) recPairs.push(['作废暂停', '']);
    for (const [label, value] of recPairs) {
      recChipsRow.appendChild(el('span', { class: 'vm-auto-chip', text: value === '' ? label : `${label} ${value}` }));
    }
  }
  return el('article', { class: 'panel vm-auto-panel', id: 'card-automation' }, [
    el('div', { class: 'vm-auto-head' }, [
      makeIconTile('spark', 'sky', 'sm'),
      el('strong', { class: 'vm-auto-title', text: '自动化调度' }),
      el('span', { class: 'vm-auto-badge', text: `每 ${auto.interval_sec || 60} 秒一次` }),
      helpButton('automationPanel', '查看自动化调度说明'),
    ]),
    el('div', { class: 'vm-auto-grid' }, [
      el('div', { class: 'vm-auto-item' }, [
        el('span', { class: 'vm-auto-lab', text: '下次检查' }),
        el('span', { class: 'vm-auto-val', id: 'auto-next', text: nextText }),
      ]),
      el('div', { class: 'vm-auto-item' }, [
        el('span', { class: 'vm-auto-lab', text: '上次耗时' }),
        el('span', { class: 'vm-auto-val', id: 'auto-lastms', text: auto.last_tick_ms === null ? '—' : `${auto.last_tick_ms} ms` }),
      ]),
      el('div', { class: 'vm-auto-item' }, [
        el('span', { class: 'vm-auto-lab', text: '补发队列' }),
        el('span', { class: 'vm-auto-val', id: 'auto-backlog', text: `${auto.outbox_backlog ?? 0} 条` }),
      ]),
      el('div', { class: 'vm-auto-item' }, [
        el('span', { class: 'vm-auto-lab', text: '上线后观察' }),
        el('span', { class: 'vm-auto-val', id: 'auto-observed', text: `${auto.observed_count ?? 0} 条` }),
      ]),
    ]),
    el('div', { class: 'vm-auto-status' }, [
      el('span', { class: `vm-auto-dot${kbWarn ? ' is-warn' : ''}`, 'aria-hidden': 'true' }),
      el('span', { id: 'auto-kb', text: `知识库 · ${kbLabel}` }),
    ]),
    chipsRow,
    recChipsRow,
    el('div', { class: 'vm-auto-line', text: '每分钟按发布时间判到期，停机后补跑，超 7 天标过期；每次台账导入自动对账清孤儿。' }),
  ]);
}

// 定时任务心跳看门狗卡片（归属引擎段，展示所有已登记与已上报任务状态及超时/从未上报黄牌）
export function buildHeartbeatsCard(hb) {
  const data = hb && typeof hb === 'object' ? hb : null;
  const items = Array.isArray(data?.items) ? data.items : [];
  const alertCount = Number(data?.alert_count || 0);
  const threshold = Number(data?.default_threshold_hours || 26);

  const card = el('article', {
    class: items.length === 0 ? 'panel ops-compact-empty' : 'panel',
    id: 'card-heartbeats',
  });
  card.appendChild(
    el('div', { class: 'ph' }, [
      el('div', { class: 'flex-row' }, [
        makeIconTile(alertCount > 0 ? 'alert' : 'shield', alertCount > 0 ? 'amber' : 'mint', 'sm'),
        el('div', null, [
          el('h3', { text: '定时任务心跳看门狗' }),
          el('div', {
            class: 'muted',
            text:
              items.length === 0
                ? `默认日更阈值 ${threshold} 小时；定时任务成功后上报心跳即可自动监控`
                : `共监控 ${items.length} 项任务，默认超时阈值 ${threshold} 小时（超时或从未上报亮黄牌提醒）`,
          }),
        ]),
      ]),
      el('span', {
        class: `light ${alertCount > 0 ? 'lamp-orange' : 'lamp-green'}`,
        text: data?.lamp_text || (alertCount > 0 ? `${alertCount} 项黄牌提醒` : '运行正常'),
      }),
    ])
  );

  if (items.length === 0) {
    card.appendChild(
      el('div', {
        class: 'muted',
        text: '当前尚未登记或上报任何定时任务心跳；可在任务成功后执行 wb heartbeat mark 或在配置中登记 heartbeats.tasks。',
      })
    );
    return card;
  }

  const list = el('div', { class: 'stack' });
  for (const it of items) {
    const isWarn = it.alert_level !== 'green';
    const metaParts = [];
    if (it.owner) metaParts.push(`负责：${it.owner}`);
    metaParts.push(`阈值 ${it.threshold_hours || threshold} 小时`);
    metaParts.push(it.last_ok_at ? `上次成功：${fmtTime(it.last_ok_at)}` : '尚未成功上报');
    if (it.note) metaParts.push(it.note);

    list.appendChild(
      el('div', { class: 'row-item' }, [
        el('div', { class: 'ops-row-body' }, [
          el('strong', { text: it.display_name || it.label || it.slug }),
          el('div', { class: 'muted', text: it.message_zh }),
          el('div', { class: 'muted', text: metaParts.join(' · ') }),
        ]),
        el('span', {
          class: `chip ${isWarn ? 'chip-yellow' : 'chip-green'}`,
          text: it.state_zh || (isWarn ? '需排查' : '运行正常'),
        }),
      ])
    );
  }
  card.appendChild(list);
  return card;
}

// —— 自动化调度面板：原地刷新（不整页重渲染，避免打断输入与滚动）——
