/**
 * 内容与把关视图（views/works.js）
 */
import { el, labelOf } from '../components/dom.js';
import { EDIT_WINDOW_STATE_LABELS, LINE_LABELS, PLATFORM_LABELS } from '../components/i18n.js';
import { showToast } from '../components/toast.js';
import { helpButton } from '../components/help.js';
import { ACTIVE_RED_STATUSES, isRedBlockedWork, statusChip, levelChip } from '../components/chip.js';
import { makeEmpty } from '../components/states.js';
import { renderPager } from '../components/pager.js';
import { todayShanghaiStr, overdueDaysOfWork, isNeedsProductionWork, cleanTitle, safeTruncate, fmtTime, formatActionErrorZh, formatReconcileSuggestionMeta } from '../components/format.js';
import { COVER_AR_BUCKETS, platMetaOf, isPortraitPlatform, isVideoTextCardPlatform, coverArClassOfPlatform, syncCoverArClass, familyOf, makeBrandLogo, isMobileViewport, resolveWorkCoverPath } from '../components/platforms.js';
import { state, withBusyButton, confirmDialog, apiFetch, assetUrl, refreshFaults, renderRoute } from '../components/api.js';
import { openWorkDetailSheet } from './work-sheet.js';

export function partitionWorksBuckets(allWorks, todayStr = todayShanghaiStr()) {
  const RED_ELIGIBLE_STATUSES = new Set(['drafting', 'ready', 'awaiting_publish', 'scheduled']);
  const isUnpubWork = (w) => w.status !== 'published' && w.status !== 'restricted' && !w.review_archived;
  const isRedEligibleWork = (w) => RED_ELIGIBLE_STATUSES.has(w.status) && !w.review_archived;
  const workSortRank = (w) => {
    if (w.review_archived) return 4;
    if (isRedEligibleWork(w) && w.compliance_level === 'red') return 0;
    if (isUnpubWork(w)) return 1;
    if (w.compliance_level === 'red') return 2;
    return 3;
  };
  const sortedWorks = [...(Array.isArray(allWorks) ? allWorks : [])].sort((a, b) => workSortRank(a) - workSortRank(b));
  const urgentRedWorks = sortedWorks.filter((w) => isRedEligibleWork(w) && w.compliance_level === 'red');
  const activeWorks = sortedWorks.filter((w) => !w.review_archived);
  const buckets = {
    red: urgentRedWorks,
    pending: activeWorks.filter(
      (w) => ['idea', 'drafting', 'ready', 'awaiting_publish'].includes(w.status) && !isRedBlockedWork(w)
    ),
    scheduled: activeWorks.filter((w) => w.status === 'scheduled'),
    published: activeWorks.filter((w) => w.status === 'published' || w.status === 'restricted'),
    review_archive: sortedWorks.filter((w) => Boolean(w.review_archived)),
    all: activeWorks,
  };
  const overdueItems = activeWorks.filter((w) => overdueDaysOfWork(w, todayStr) > 0);
  const needsProductionItems = activeWorks.filter((w) => isNeedsProductionWork(w, todayStr));
  return { sortedWorks, urgentRedWorks, buckets, overdueItems, needsProductionItems };
}

export async function renderWorks(root, query) {
  // 8 秒内的列表数据直接复用，翻页体感即时；过期或首次进入才走网络
  let allWorks = null;
  if (Array.isArray(state.worksCache) && Date.now() - Number(state.worksCacheAt || 0) < 8000) {
    allWorks = state.worksCache;
  } else {
    const { data } = await apiFetch('/api/works?limit=200&include_archived=1');
    allWorks = data.items || [];
    state.worksCache = allWorks;
    state.worksCacheAt = Date.now();
  }
  const isAdmin = state.role === 'admin';

  const worksTodayStr = todayShanghaiStr();
  const isOverdueFilter = query.get('overdue') === '1';
  const isNeedsProductionFilter = query.get('needs_production') === '1';
  if (query.get('level') === 'red') {
    if (state.worksTab !== 'red') state.pagers.works.page = 1;
    state.worksTab = 'red';
  } else if (isOverdueFilter || isNeedsProductionFilter) {
    if (state.worksTab !== 'pending') state.pagers.works.page = 1;
    state.worksTab = 'pending';
  } else if (query.get('tab') === 'review_archive') {
    if (state.worksTab !== 'review_archive') state.pagers.works.page = 1;
    state.worksTab = 'review_archive';
  }

  const { urgentRedWorks, buckets, overdueItems, needsProductionItems } = partitionWorksBuckets(allWorks, worksTodayStr);

  if (!state.worksTab) {
    state.worksTab = urgentRedWorks.length > 0 ? 'red' : 'all';
  }

  const isArchiveTab = state.worksTab === 'review_archive';
  const headControls = [
    el('div', { class: isArchiveTab ? 'seg works-mode-seg is-hidden' : 'seg works-mode-seg', 'aria-hidden': isArchiveTab ? 'true' : null }, [
      el('button', {
        class: state.worksMode === 'wall' ? 'on' : '',
        type: 'button',
        text: '海报墙',
        onClick: () => {
          state.worksMode = 'wall';
          renderRoute();
        },
      }),
      el('button', {
        class: state.worksMode === 'table' ? 'on' : '',
        type: 'button',
        text: '台账表',
        onClick: () => {
          state.worksMode = 'table';
          renderRoute();
        },
      }),
    ]),
  ];
  if (isAdmin) {
    headControls.push(
      el('button', {
        class: 'btn btn-sm btn-coral',
        type: 'button',
        text: '全部重新检测',
        onClick: async (ev) => {
          const btn = ev.currentTarget;
          const ok = await confirmDialog('全部重新检测', '将对全部作品重新运行 14 条合规门禁规则，是否继续？', '开始检测');
          if (!ok) return;
          await withBusyButton(btn, '检测中…', async () => {
            try {
              const { data: res } = await apiFetch('/api/works/check-all', { method: 'POST', body: {} });
              showToast(`检测完成：红${res.red}黄${res.yellow}绿${res.green}`);
              await refreshFaults({ force: true });
              await renderRoute();
            } catch (err) {
              showToast(formatActionErrorZh('重新检测', err));
            }
          });
        },
      })
    );
  }
  const worksHelpBtn = helpButton('worksKpis', '查看这几条计数的口径');
  worksHelpBtn.classList.add('works-help-btn');
  const headRight = [
    el('div', { class: 'flex-row works-head-controls' }, headControls),
    worksHelpBtn,
  ];

  root.appendChild(
    el('div', { class: 'page-head works-page-head' }, [
      el('div', { class: 'works-head-copy' }, [
        el('h1', { class: 'h1', text: '内容与把关' }),
        el('p', { class: 'lead', text: '每条作品能不能发、卡在哪条红线' }),
      ]),
      el('div', { class: 'flex-row works-head-actions' }, headRight),
    ])
  );

  // Triage tabs (§1.3 + M2.8 复盘留档分流 + W142 移动端 3×2 两行收口)
  const tabsDef = [
    ['red', '待修红灯'],
    ['pending', '待发'],
    ['scheduled', '定时中'],
    ['published', '已上线'],
    ['review_archive', '复盘留档'],
    ['all', '全部'],
  ];
  root.appendChild(
    el(
      'div',
      { class: 'triage-tabs works-triage-tabs' },
      tabsDef.map(([k, label]) =>
        el(
          'button',
          {
            class: state.worksTab === k ? 'triage-tab on' : 'triage-tab',
            type: 'button',
            onClick: () => {
              state.worksTab = k;
              state.pagers.works.page = 1;
              state.selectedWorkId = null;
              state.workDetailDismissed = false;
              if (location.hash.includes('?')) {
                history.replaceState(null, '', '#/works');
              }
              renderRoute();
            },
          },
          [
            label,
            el('span', {
              class: k === 'red' && buckets.red.length > 0 && state.worksTab !== 'red' ? 'cnt is-hot' : 'cnt',
              text: String(buckets[k].length),
            }),
          ]
        )
      )
    )
  );

  const items = isOverdueFilter
    ? overdueItems
    : isNeedsProductionFilter
      ? needsProductionItems
      : buckets[state.worksTab] || buckets.all;
  const worksPg = state.pagers.works;
  const worksTotalPages = Math.max(1, Math.ceil(items.length / worksPg.pageSize));
  if (worksPg.page > worksTotalPages) worksPg.page = worksTotalPages;
  if (worksPg.page < 1) worksPg.page = 1;
  const pagedItems = items.slice((worksPg.page - 1) * worksPg.pageSize, worksPg.page * worksPg.pageSize);
  const worksPagerNode = renderPager({
    total: items.length,
    page: worksPg.page,
    pageSize: worksPg.pageSize,
    pageSizeOptions: [10, 20, 50],
    id: 'pager-works',
    scrollTarget: '#works-list-anchor',
    onChange: ({ page, pageSize, scrollTarget }) => {
      state.pagers.works.page = page;
      state.pagers.works.pageSize = pageSize;
      renderRoute({ scrollToList: scrollTarget });
    },
  });

  // Deep-link support (e.g. from Overview Hero or Calendar row): open bottom sheet without scrolling or replacing list
  if (state.selectedWorkId) {
    const targetId = state.selectedWorkId;
    queueMicrotask(() => {
      const existing = document.getElementById('work-detail-sheet');
      if (!existing || existing.dataset.workId !== String(targetId)) {
        openWorkDetailSheet(targetId);
      }
    });
  }

  if (!items.length) {
    const emptyTitle =
      state.worksTab === 'red'
        ? '待发作品零红灯'
        : isArchiveTab
          ? '暂无复盘留档作品'
          : '当前分流下暂无作品';
    const emptySub =
      state.worksTab === 'red'
        ? '当前所有草稿、待发与定时作品均无合规红灯拦截。'
        : isArchiveTab
          ? '已上线且不可编辑或有二次限流风险的历史红灯作品会归入此处留作选题复盘。'
          : '切换到其他分流标签查看全部作品。';
    root.appendChild(el('div', { class: 'panel' }, makeEmpty(emptyTitle, emptySub)));
    return;
  }

  if (isArchiveTab) {
    root.appendChild(
      el(
        'div',
        { class: 'review-archive-list', id: 'works-list-anchor' },
        pagedItems.map((w) => {
          const dispTitle = cleanTitle(w.title);
          const coverPath = resolveWorkCoverPath(w);
          const winLabel = labelOf(EDIT_WINDOW_STATE_LABELS, w.edit_window_state, '复盘留档');
          const archivedAtText = w.review_archived_at ? `归档于 ${fmtTime(w.review_archived_at)}` : '已复盘留档';
          const actBtns = [
            el('button', {
              class: 'btn btn-sm btn-soft',
              type: 'button',
              text: '查看详情与预检',
              onClick: () => {
                openWorkDetailSheet(w.id);
              },
            }),
          ];
          if (isAdmin) {
            actBtns.push(
              el('button', {
                class: 'btn btn-sm',
                type: 'button',
                text: '移回列表',
                onClick: (ev) =>
                  withBusyButton(ev.currentTarget, '移回中…', async () => {
                    try {
                      await apiFetch(`/api/works/${encodeURIComponent(w.id)}/review-archive`, {
                        method: 'POST',
                        body: { archived: false },
                      });
                      showToast('已移回常规作品列表');
                      await refreshFaults({ force: true });
                      await renderRoute({ preserveScroll: true });
                    } catch (err) {
                      showToast(formatActionErrorZh('移回列表', err));
                    }
                  }),
              })
            );
          }
          return el('article', { class: 'panel review-archive-card' }, [
            el('div', { class: 'review-archive-top' }, [
              el('div', { class: 'review-archive-main' }, [
                coverPath
                  ? el('div', { class: 'review-archive-thumb' }, [
                      el('img', { src: assetUrl(coverPath), alt: dispTitle, loading: 'lazy' }),
                    ])
                  : null,
                el('div', { class: 'review-archive-body' }, [
                  el('div', { class: 'poster-ep' }, [
                    makeBrandLogo(w.platform, 'sm'),
                    el('span', { text: `${labelOf(PLATFORM_LABELS, w.platform, w.platform)} · ${w.plan_date || '未排期'} · ${archivedAtText}` }),
                  ]),
                  el('h3', { class: 'review-archive-title', text: dispTitle }),
                  el('div', { class: 'poster-mt' }, [
                    statusChip(w),
                    w.reconcile_voided
                      ? el('span', { class: 'chip chip-muted', text: '对账作废' })
                      : el('span', { class: 'chip-inline' }, [
                          el('span', { class: 'chip chip-info', text: winLabel }),
                          helpButton('editLock', '查看已过审锁窗说明'),
                        ]),
                    levelChip(w),
                  ]),
                ]),
              ]),
              el('div', { class: 'review-archive-actions' }, actBtns),
            ]),
            w.review_note
              ? el('p', { class: 'review-archive-note', text: `复盘备注：${w.review_note}` })
              : null,
          ]);
        })
      )
    );
    if (worksPagerNode) root.appendChild(worksPagerNode);
    return;
  }

  if (state.worksMode === 'wall') {
    const isSingle = pagedItems.length === 1;
    const wallNode = el('div', { class: isSingle ? 'wall is-single' : 'wall' });
    const cardEntries = pagedItems.map((w, idx) => {
      const isPortrait = isPortraitPlatform(w.platform);
      const dispTitle = cleanTitle(w.title);
      const coverPath = resolveWorkCoverPath(w);
      const lineLabel = labelOf(LINE_LABELS, w.line, '常规内容');
      // 移动端卡片窄，摘要只留结论「未生产封面素材」——「点击查看…」是点开后才需要的信息
      const summarySnippet = isMobileViewport() ? '未生产封面素材' : buildTextCardSnippet(w);
      const coverImg = coverPath
        ? el('img', { class: 'poster-img', src: assetUrl(coverPath), alt: dispTitle, loading: 'lazy' })
        : null;
      // 容器先按平台既有规格撑住版式，图片加载完成后按真实宽高比切到最贴近的比例桶（contain 零裁切）
      const mediaNode = el(
        'div',
        {
          class: coverPath
            ? `poster-media ${isPortrait ? 'portrait' : ''} ${coverArClassOfPlatform(w.platform)}`.replace(/\s+/g, ' ').trim()
            : 'poster-media is-text-card',
        },
        [
          coverImg ||
            el('div', { class: 'poster-fallback' }, [
              el('div', { class: 'poster-fallback-head' }, [
                el('span', { class: 'poster-fallback-stage', text: fallbackStageLabel(w) }),
                el('span', { class: 'chip chip-tint-line', text: lineLabel }),
              ]),
              el('p', { class: 'poster-fallback-summary', text: summarySnippet }),
            ]),
        ]
      );
      if (coverImg) syncCoverArClass(mediaNode, coverImg);
      const cardNode = el(
        'article',
        {
          class: isSingle ? 'panel poster poster-single' : 'panel poster',
          'data-wall-idx': String(idx),
          onClick: () => {
            openWorkDetailSheet(w.id);
          },
        },
        [
          mediaNode,
          el('div', { class: 'poster-tx' }, [
            el('div', { class: 'poster-ep' }, [
              makeBrandLogo(w.platform, 'sm'),
              // 移动端：平台名 + 计划日期，4 字以内保留完整形态，超过 4 字退回主平台简称；PC 端维持完整写法。
              el('span', {
                text: isMobileViewport()
                  ? `${(function (full) {
                      return full.length <= 4 ? full : platMetaOf(w.platform).label || full;
                    })(labelOf(PLATFORM_LABELS, w.platform, w.platform))} · ${w.plan_date || '未排期'}`
                  : `${labelOf(PLATFORM_LABELS, w.platform, w.platform)} · ${w.plan_date || '未排期'}`,
              }),
            ]),
            el('h3', { text: dispTitle }),
            isSingle
              ? el('p', {
                  class: 'muted',
                  text: `变现线：${lineLabel} · 点击弹出完整素材与 14 条合规预检详情`,
                })
              : null,
            el('div', { class: 'poster-mt' }, [
              statusChip(w),
              !w.review_archived && overdueDaysOfWork(w, worksTodayStr) > 0
                ? el('span', {
                    class: 'chip chip-red poster-overdue-chip',
                    text: `逾期 ${overdueDaysOfWork(w, worksTodayStr)} 天`,
                  })
                : null,
              !w.review_archived && w.status !== 'published' && w.status !== 'restricted' && w.ledger_missing === true
                ? el('span', { class: 'chip chip-yellow', text: '待核缺账' })
                : null,
              !w.review_archived && w.status !== 'published' && w.status !== 'restricted' && w.reconcile_suggestion
                ? (() => {
                    const sm = formatReconcileSuggestionMeta(w.reconcile_suggestion);
                    return sm ? el('span', { class: sm.chipClass, title: sm.tooltip, text: sm.chipLabel }) : null;
                  })()
                : null,
              levelChip(w),
            ]),
          ]),
        ]
      );
      return { w, idx, cardNode, mediaNode, coverImg, coverPath, dispTitle };
    });

    const initialColCount = resolveWallColumnCount(isSingle);
    layoutWallColumns(wallNode, cardEntries, initialColCount, { useMeasured: false });

    let rebalanceRaf = 0;
    const scheduleRebalance = () => {
      if (rebalanceRaf || !wallNode.isConnected) return;
      rebalanceRaf = requestAnimationFrame(() => {
        rebalanceRaf = 0;
        if (!wallNode.isConnected) return;
        layoutWallColumns(wallNode, cardEntries, resolveWallColumnCount(isSingle), { useMeasured: true });
      });
    };

    for (const entry of cardEntries) {
      if (entry.coverImg && !(entry.coverImg.complete && entry.coverImg.naturalWidth > 0)) {
        entry.coverImg.addEventListener('load', scheduleRebalance, { once: true });
      }
    }

    if (!isSingle && typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
      const mql = window.matchMedia('(min-width: 1024px)');
      const onMqChange = () => {
        if (!wallNode.isConnected) {
          mql.removeEventListener('change', onMqChange);
          return;
        }
        layoutWallColumns(wallNode, cardEntries, resolveWallColumnCount(false), { useMeasured: true });
      };
      mql.addEventListener('change', onMqChange);
    }

    root.appendChild(
      el('section', { class: 'works-board', id: 'works-list-anchor' }, [
        wallNode,
        worksPagerNode,
      ])
    );
    queueMicrotask(scheduleRebalance);
    return;
  }

  const tbody = el(
    'tbody',
    null,
    pagedItems.map((w) =>
      el(
        'tr',
        {
          class: 'clickable',
          onClick: () => {
            openWorkDetailSheet(w.id);
          },
        },
        [
          el('td', { 'data-label': '计划日期', text: w.plan_date || '—' }),
          el('td', { 'data-label': '平台' }, el('span', { class: 'flex-row' }, [makeBrandLogo(w.platform, 'sm'), labelOf(PLATFORM_LABELS, w.platform, w.platform)])),
          el('td', { 'data-label': '作品标题', text: cleanTitle(w.title) }),
          el(
            'td',
            { 'data-label': '状态' },
            !w.review_archived && w.status !== 'published' && w.status !== 'restricted' && (w.ledger_missing === true || w.reconcile_suggestion)
              ? el('span', { class: 'flex-row' }, [
                  statusChip(w),
                  w.ledger_missing === true ? el('span', { class: 'chip chip-yellow', text: '待核缺账' }) : null,
                  w.reconcile_suggestion
                    ? (() => {
                        const sm = formatReconcileSuggestionMeta(w.reconcile_suggestion);
                        return sm ? el('span', { class: sm.chipClass, title: sm.tooltip, text: sm.chipLabel }) : null;
                      })()
                    : null,
                ])
              : statusChip(w)
          ),
          el(
            'td',
            { 'data-label': '合规门禁' },
            levelChip(w)
          ),
        ]
      )
    )
  );
  root.appendChild(
    el('div', { class: 'panel', id: 'works-list-anchor' }, [
      el('div', { class: 'tw works-ledger-tw' }, [
        el('table', null, [
          el('thead', null, el('tr', null, ['计划日期', '平台', '作品标题', '状态', '合规门禁'].map((h) => el('th', { text: h })))),
          tbody,
        ]),
      ]),
      worksPagerNode,
    ])
  );
}

function resolveWallColumnCount(isSingle) {
  if (isSingle) return 1;
  if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
    return window.matchMedia('(min-width: 1024px)').matches ? 3 : 2;
  }
  return 3;
}

function estimatePosterCardHeight(entry, colW, isDesktop) {
  const { w, coverPath, coverImg, mediaNode, dispTitle } = entry;
  let mediaH = isDesktop ? 88 : 98;
  if (coverPath) {
    let ratio = 16 / 9;
    if (coverImg && coverImg.complete && coverImg.naturalWidth > 0 && coverImg.naturalHeight > 0) {
      ratio = coverImg.naturalWidth / coverImg.naturalHeight;
    } else {
      const arCls =
        (mediaNode && COVER_AR_BUCKETS.find(([cls]) => mediaNode.classList.contains(cls))?.[0]) ||
        coverArClassOfPlatform(w.platform);
      const found = COVER_AR_BUCKETS.find(([cls]) => cls === arCls);
      if (found) ratio = found[1];
    }
    mediaH = colW / Math.max(0.25, ratio);
    if (isDesktop && mediaH > 520) mediaH = 520;
  }
  const titleLen = String(dispTitle || '').length;
  const bodyH = isDesktop ? (titleLen > 18 ? 131 : 111) : titleLen > 12 ? 105 : 88;
  return Math.round(mediaH + bodyH);
}

// 最短列分配（W169）：先按最短列贪心，再对中后段做局部保序微调，保证每列内部严格保持原顺序且列高差 ≤ 60px
function assignWallColumns(heights, colCount, gap) {
  const n = heights.length;
  const cols = Math.max(1, Number(colCount) || 1);
  const colOf = new Array(n).fill(0);
  if (cols === 1 || n === 0) return colOf;

  const ch = new Array(cols).fill(0);
  const cnt = new Array(cols).fill(0);
  for (let i = 0; i < n; i += 1) {
    let best = 0;
    for (let c = 1; c < cols; c += 1) {
      if (ch[c] < ch[best]) best = c;
    }
    colOf[i] = best;
    ch[best] += (cnt[best] > 0 ? gap : 0) + heights[i];
    cnt[best] += 1;
  }

  if (n <= cols * 2) return colOf;

  const evalSpread = () => {
    const h = new Array(cols).fill(0);
    const c = new Array(cols).fill(0);
    for (let i = 0; i < n; i += 1) {
      const k = colOf[i];
      h[k] += (c[k] > 0 ? gap : 0) + heights[i];
      c[k] += 1;
    }
    let minH = h[0];
    let maxH = h[0];
    for (let k = 1; k < cols; k += 1) {
      if (h[k] < minH) minH = h[k];
      if (h[k] > maxH) maxH = h[k];
    }
    return maxH - minH;
  };

  for (let iter = 0; iter < 12; iter += 1) {
    const curSp = evalSpread();
    if (curSp <= 30) break;
    let bestSp = curSp;
    let bestAction = null;
    for (let i = cols; i < n; i += 1) {
      const orig = colOf[i];
      for (let target = 0; target < cols; target += 1) {
        if (target === orig) continue;
        colOf[i] = target;
        const sp = evalSpread();
        if (sp < bestSp) {
          bestSp = sp;
          bestAction = ['move', i, target];
        }
      }
      colOf[i] = orig;
    }
    for (let i = cols; i < n; i += 1) {
      for (let j = i + 1; j < Math.min(n, i + 6); j += 1) {
        if (colOf[i] === colOf[j]) continue;
        const ci = colOf[i];
        const cj = colOf[j];
        colOf[i] = cj;
        colOf[j] = ci;
        const sp = evalSpread();
        if (sp < bestSp) {
          bestSp = sp;
          bestAction = ['swap', i, j];
        }
        colOf[i] = ci;
        colOf[j] = cj;
      }
    }
    if (!bestAction) break;
    if (bestAction[0] === 'move') {
      colOf[bestAction[1]] = bestAction[2];
    } else {
      const i = bestAction[1];
      const j = bestAction[2];
      const tmp = colOf[i];
      colOf[i] = colOf[j];
      colOf[j] = tmp;
    }
  }
  return colOf;
}

function layoutWallColumns(wallNode, cardEntries, colCount, { useMeasured = false } = {}) {
  const cols = Math.max(1, Number(colCount) || 1);
  const vpW = typeof window !== 'undefined' ? window.innerWidth || 1280 : 1280;
  const isDesktop = vpW >= 768;
  const gap = cols === 1 ? 0 : vpW >= 1024 ? 18 : vpW >= 680 ? 14 : vpW <= 375 ? 8 : 10;
  const wallW = wallNode.clientWidth > 0 ? wallNode.clientWidth : Math.min(1276, vpW - 40);
  const colW = Math.max(120, (wallW - gap * (cols - 1)) / cols);

  const heights = cardEntries.map((entry) => {
    if (useMeasured && entry.cardNode.offsetHeight > 0) return Math.round(entry.cardNode.offsetHeight);
    return estimatePosterCardHeight(entry, colW, isDesktop);
  });
  const colOf = assignWallColumns(heights, cols, gap);

  const existingCols = [...wallNode.querySelectorAll(':scope > .wall-col')];
  let colNodes = existingCols;
  if (colNodes.length !== cols) {
    colNodes = Array.from({ length: cols }, () => el('div', { class: 'wall-col' }));
    wallNode.replaceChildren(...colNodes);
  }

  const targetLists = Array.from({ length: cols }, () => []);
  for (let i = 0; i < cardEntries.length; i += 1) {
    targetLists[colOf[i]].push(cardEntries[i].cardNode);
  }

  for (let c = 0; c < cols; c += 1) {
    const colEl = colNodes[c];
    const desired = targetLists[c];
    const current = [...colEl.children];
    const same = current.length === desired.length && desired.every((node, idx) => current[idx] === node);
    if (!same) {
      for (const node of desired) {
        if (typeof colEl.moveBefore === 'function' && node.parentNode) {
          try {
            colEl.moveBefore(node, null);
            continue;
          } catch {
            // 降级 appendChild
          }
        }
        colEl.appendChild(node);
      }
    }
  }
}



function fallbackStageLabel(w) {
  if (!w) return '选题阶段';
  if (w.status === 'idea') return '选题阶段';
  if (ACTIVE_RED_STATUSES.has(w.status)) return '待发素材';
  return '无封面留档';
}

function buildTextCardSnippet(w) {
  const desc = String(w.desc_text || '').trim();
  if (desc) return safeTruncate(desc, 48);
  const rawNotes = String(w.notes_raw || '')
    .replace(new RegExp(['https?', '://\\S+'].join(''), 'g'), '')
    .replace(/正式链接\s*[：:]\s*/g, '')
    .replace(/[`*_#]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (rawNotes) return safeTruncate(rawNotes, 48);
  if (isVideoTextCardPlatform(w?.platform)) {
    return '尚未生产封面素材 · 点击查看脚本与预检';
  }
  return '尚未生产封面素材 · 点击查看文案与预检';
}
