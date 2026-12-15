/**
 * 发稿排期视图（views/calendar.js）
 */
import { el, labelOf } from '../components/dom.js';
import { LINE_LABELS, PLATFORM_LABELS } from '../components/i18n.js';
import { showToast } from '../components/toast.js';
import { statusLabelOfWork, statusChip, complianceLabelOfWork } from '../components/chip.js';
import { makeEmpty } from '../components/states.js';
import { renderPager } from '../components/pager.js';
import { todayShanghaiStr, overdueDaysOfWork, cleanTitle, formatActionErrorZh } from '../components/format.js';
import { platMetaOf, familyOf, makeBrandLogo } from '../components/platforms.js';
import { state, apiFetch, buildLiveConfirmBar, renderRoute } from '../components/api.js';

export async function renderCalendar(root) {
  const qs = new URLSearchParams({ view: state.calendarView });
  if (state.calendarDate) qs.set('date', state.calendarDate);
  const { data } = await apiFetch(`/api/calendar?${qs.toString()}`);
  state.calendarDate = data.date;
  const isAdmin = state.role === 'admin';
  const todayMs = Date.parse(`${todayShanghaiStr()}T00:00:00+08:00`);

  const rangeStart = data.range?.start || data.from || data.date;
  const rangeEnd = data.range?.end || data.to || data.date;
  const curRangeKey = `${state.calendarView}:${rangeStart}:${rangeEnd}`;
  if (state.calendarRangeKey && state.calendarRangeKey !== curRangeKey) {
    state.pagers.calendar.page = 1;
  }
  state.calendarRangeKey = curRangeKey;
  const days = Array.isArray(data.days) ? data.days : [];
  if (!days.length && rangeStart && rangeEnd) {
    const byDate = new Map();
    for (const w of data.items || []) {
      const k = w.plan_date || rangeStart;
      if (!byDate.has(k)) byDate.set(k, []);
      byDate.get(k).push(w);
    }
    const startDt = new Date(`${rangeStart}T00:00:00Z`);
    const endDt = new Date(`${rangeEnd}T00:00:00Z`);
    for (let cur = new Date(startDt); cur <= endDt; cur.setUTCDate(cur.getUTCDate() + 1)) {
      const ds = cur.toISOString().slice(0, 10);
      days.push({ date: ds, works: byDate.get(ds) || [] });
    }
  }
  const weekNames = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];

  const copyWeekMd = () => {
    const lines = [`## 本周发稿排期（${rangeStart} 至 ${rangeEnd}）`];
    for (const day of days) {
      const ws = day.works || [];
      if (!ws.length) continue;
      lines.push(`\n### ${day.date}`);
      for (const w of ws) {
        lines.push(`- [${labelOf(PLATFORM_LABELS, w.platform, w.platform)}] ${cleanTitle(w.title)}（${statusLabelOfWork(w)} / ${complianceLabelOfWork(w)}）`);
      }
    }
    const text = lines.join('\n');
    navigator.clipboard?.writeText(text).then(
      () => showToast('已复制本周排期清单'),
      () => showToast('复制失败，请检查剪贴板权限')
    );
  };

  root.appendChild(
    el('div', { class: 'page-head cal-page-head' }, [
      el('div', null, [
        el('h1', { class: 'h1', text: '发稿排期' }),
        // 日期区间单独成行：横向放下时也会被折成「…2026-」/「12-20）」这种劈在数字中间的断法，
        // 这里用块级 span + nowrap 让它整体换行，日期始终完整。
        el('p', { class: 'lead' }, [
          '六个平台哪天有稿、哪天空着',
          el('span', { class: 'lead-range', text: `${rangeStart} 至 ${rangeEnd}` }),
        ]),
      ]),
      el('div', { class: 'cal-toolbar' }, [
        el(
          'div',
          { class: 'seg cal-view-seg', role: 'tablist', 'aria-label': '排期视图切换' },
          [['day', '日视图'], ['week', '周视图'], ['month', '月视图']].map(([val, label]) =>
            el('button', {
              class: state.calendarView === val ? 'on' : '',
              type: 'button',
              role: 'tab',
              'aria-selected': state.calendarView === val ? 'true' : 'false',
              text: label,
              onClick: () => {
                state.calendarView = val;
                state.pagers.calendar.page = 1;
                renderRoute({ preserveScroll: true });
              },
            })
          )
        ),
        el('button', {
          class: 'btn btn-sm cal-copy-btn',
          type: 'button',
          text: '复制排期',
          onClick: copyWeekMd,
        }),
      ]),
    ])
  );
  if (isAdmin) {
    root.appendChild(buildLiveConfirmBar());
  }

  const anyWorks = days.some((d) => (d.works || []).length > 0);
  if (!anyWorks) {
    root.appendChild(el('div', { class: 'panel' }, makeEmpty('该时间段还没有排稿', '切换周/月视图，或去「选题弹药库」挑一条素材转成选题。')));
    return;
  }

  const todayStr = data.date || todayShanghaiStr();
  if (state.calendarSelectedDay && !days.some((d) => d.date === state.calendarSelectedDay)) {
    state.calendarSelectedDay = '';
  }

  const CAL_RED_ELIGIBLE = new Set(['drafting', 'ready', 'awaiting_publish', 'scheduled']);
  const renderCalWorkRow = (w, dayDate, daysLeft) => {
    const isPub = w.status === 'published' || w.status === 'restricted';
    const isEarlyPublished = isPub && Boolean(w.plan_date) && w.plan_date > todayStr;
    const isRedEligible = CAL_RED_ELIGIBLE.has(w.status) && !w.review_archived;
    const isUrgentRed = isRedEligible && w.compliance_level === 'red' && daysLeft >= 0 && daysLeft <= 2;
    const overdueDays = w.review_archived ? 0 : overdueDaysOfWork(w, todayStr);
    const isOverdue = overdueDays > 0;
    const canReschedule = isAdmin && !isPub && !w.review_archived;
    const dispTitle = cleanTitle(w.title);
    const isEditableRed = isPub && !w.review_archived && w.compliance_level === 'red' && w.edit_window_state === 'editable';
    const compLabel = isEditableRed
      ? '可二次编辑（去平台修改）'
      : isPub && (w.review_archived || w.compliance_level === 'red')
        ? '已上线（复盘留档）'
        : complianceLabelOfWork(w);
    const dotTone =
      w.status === 'idea'
        ? 'is-green'
        : isPub && (w.review_archived || w.compliance_level === 'red')
          ? 'is-archived'
          : w.review_archived
            ? 'is-archived'
            : w.compliance_level === 'red'
              ? 'is-red'
              : w.compliance_level === 'yellow'
                ? 'is-yellow'
                : 'is-green';

    const reschedWrap = el('div', { class: 'cal-row-resched hidden' });
    if (canReschedule) {
      const dateInp = el('input', {
        type: 'date',
        value: w.plan_date || dayDate,
        'aria-label': '改期日期',
        onClick: (e) => e.stopPropagation(),
        onChange: async (e) => {
          e.stopPropagation();
          if (!dateInp.value) return;
          try {
            await apiFetch(`/api/works/${encodeURIComponent(w.id)}`, {
              method: 'PATCH',
              headers: { 'If-Match': `"${w.version || 1}"` },
              body: { plan_date: dateInp.value },
            });
            showToast(`已改期至 ${dateInp.value}`);
            renderRoute();
          } catch (err) {
            showToast(formatActionErrorZh('改期', err));
          }
        },
      });
      reschedWrap.appendChild(el('span', { class: 'muted', text: '调整排期至：' }));
      reschedWrap.appendChild(dateInp);
    }

    // Strictly 1 primary status pill per row; only active-production red highlights directly (excludes idea)
    let primaryPill;
    if (isRedEligible && w.compliance_level === 'red') {
      primaryPill = el('span', {
        class: 'st-chip crit',
        text: isUrgentRed ? '临期红灯' : statusLabelOfWork(w),
      });
    } else if (!isPub) {
      primaryPill = statusChip(w);
    } else {
      primaryPill = statusChip(w);
    }

    const calRowCls = [
      'cal-row',
      isRedEligible && w.compliance_level === 'red' ? 'is-alert' : '',
      isOverdue ? 'is-overdue' : '',
    ]
      .filter(Boolean)
      .join(' ');

    return el(
      'div',
      {
        class: calRowCls,
        onClick: () => {
          state.selectedWorkId = w.id;
          state.workDetailDismissed = false;
          location.hash = '#/works';
        },
      },
      [
        el('div', { class: 'cal-row-line-main' }, [
          el('div', { class: 'cal-row-plat' }, [
            makeBrandLogo(w.platform, 'sm'),
            el('span', { class: 'cal-row-plat-name', text: labelOf(PLATFORM_LABELS, w.platform, w.platform) }),
          ]),
          el('div', { class: 'cal-row-mid' }, [
            el('span', { class: 'cal-row-title', title: dispTitle, text: dispTitle }),
            el('span', {
              class: 'cal-row-sub',
              text: isEarlyPublished
                ? `${labelOf(LINE_LABELS, w.line, '常规内容')} · 已提前上线`
                : labelOf(LINE_LABELS, w.line, '常规内容'),
            }),
          ]),
          el('div', { class: 'cal-row-right' }, [
            isPub
              ? null
              : el('span', {
                  class: `cal-dot ${dotTone}`,
                  title: w.review_archived && w.compliance_level === 'red' ? '历史红灯留档（不影响上线）' : compLabel,
                  'aria-label': compLabel,
                }),
            primaryPill,
            isOverdue
              ? el('span', { class: 'chip chip-red cal-overdue-chip', text: `逾期 ${overdueDays} 天` })
              : null,
            canReschedule
              ? el('button', {
                  class: 'cal-resched-btn',
                  type: 'button',
                  'aria-expanded': 'false',
                  text: '改期',
                  onClick: (e) => {
                    e.stopPropagation();
                    const opened = !reschedWrap.classList.toggle('hidden');
                    e.currentTarget.setAttribute('aria-expanded', String(opened));
                  },
                })
              : null,
          ]),
        ]),
        canReschedule ? reschedWrap : null,
      ]
    );
  };

  // Top compact 7-column calendar grid (Week: 7 cells in 1 row; Month: standard 7-column Mon-Sun calendar, ZERO horizontal scroll)
  if (state.calendarView !== 'day') {
    const activeCount = days.filter((d) => d.works.length > 0).length;
    const totalCount = days.reduce((s, d) => s + d.works.length, 0);
    const emptyCount = days.length - activeCount;

    const firstDow = days.length ? new Date(`${days[0].date}T12:00:00+08:00`).getDay() : 1;
    const leadingPads = state.calendarView === 'month' ? (firstDow + 6) % 7 : 0;

    const gridCells = [];
    for (let i = 0; i < leadingPads; i += 1) {
      gridCells.push(el('div', { class: 'cal-cell-pad', 'aria-hidden': 'true' }));
    }
    for (const day of days) {
      const isToday = day.date === todayStr;
      const isSelected = state.calendarSelectedDay === day.date;
      const hasWorks = day.works.length > 0;
      const dayNum = Number(day.date.slice(8, 10));
      const allUniqPlats = [...new Set(day.works.map((w) => familyOf(w.platform)))];
      const visiblePlats = allUniqPlats.slice(0, 3);
      const extraPlatCount = Math.max(0, allUniqPlats.length - visiblePlats.length);
      const mobileExtraCount = Math.max(0, allUniqPlats.length - 2);
      const cls = [
        'cal-cell',
        hasWorks ? 'has-works' : 'is-empty',
        isToday ? 'is-today' : '',
        isSelected ? 'is-selected' : '',
      ]
        .filter(Boolean)
        .join(' ');
      gridCells.push(
        el(
          'button',
          {
            class: cls,
            type: 'button',
            'aria-label': `${day.date} ${hasWorks ? `${day.works.length} 篇排期（${allUniqPlats.length} 个平台）` : '空档'}`,
            onClick: () => {
              state.calendarSelectedDay = isSelected ? '' : day.date;
              state.pagers.calendar.page = 1;
              renderRoute({ preserveScroll: true });
            },
          },
          [
            el('span', { class: 'cal-cell-num-row' }, [
              el('span', { class: 'cal-cell-num', text: String(dayNum) }),
              isToday ? el('span', { class: 'cal-today-tag', text: '今' }) : null,
            ]),
            hasWorks
              ? el('span', { class: 'cal-cell-cnt', text: `${day.works.length}篇` })
              : null,
            visiblePlats.length
              ? el('span', { class: 'cal-cell-dots' }, [
                  ...visiblePlats.map((pk, idx) => {
                    const meta = platMetaOf(pk);
                    return el('span', { class: idx >= 2 ? `dot-sw ${meta.cls} dot-sw-pc-only` : `dot-sw ${meta.cls}` });
                  }),
                  extraPlatCount > 0
                    ? el('span', { class: 'cal-dot-more', text: `+${extraPlatCount}` })
                    : null,
                  mobileExtraCount > 0
                    ? el('span', { class: 'cal-dot-more-mob', text: `+${mobileExtraCount}` })
                    : null,
                ])
              : null,
          ]
        )
      );
    }

    const weekdayLabels = ['一', '二', '三', '四', '五', '六', '日'];
    const calGridWrap = el('div', { class: 'cal-grid-wrap' }, [
      el(
        'div',
        { class: 'cal-weekdays', 'aria-hidden': 'true' },
        weekdayLabels.map((w) => el('span', { class: 'cal-wd', text: w }))
      ),
      el(
        'div',
        { class: state.calendarView === 'month' ? 'cal-grid-7 is-month' : 'cal-grid-7 is-week' },
        gridCells
      ),
    ]);

    root.appendChild(
      el('section', { class: 'panel cal-overview' }, [
        el('div', { class: 'ph cal-overview-head' }, [
          el('div', { class: 'flex-row' }, [
            el('h3', { text: state.calendarView === 'month' ? '本月排期日历' : '本周排期总览' }),
            el('span', { class: 'chip chip-cal-total', text: `共 ${totalCount} 篇` }),
            el('span', { class: 'chip chip-muted', text: `有稿 ${activeCount} 天 · 空档 ${emptyCount} 天` }),
          ]),
          state.calendarSelectedDay
            ? el('button', {
                class: 'btn btn-sm',
                type: 'button',
                text: '显示全部有稿日',
                onClick: () => {
                  state.calendarSelectedDay = '';
                  state.pagers.calendar.page = 1;
                  renderRoute({ preserveScroll: true });
                },
              })
            : el('span', { class: 'cal-grid-hint', text: '点击任意日期单日聚焦' }),
        ]),
        calGridWrap,
      ])
    );
  }

  // Editorial Day Sections below: unified status filter + hide 0-count days so empty filters never repeat dashed boxes!
  const baseVisibleDays =
    state.calendarView === 'day'
      ? days
      : state.calendarSelectedDay
        ? days.filter((d) => d.date === state.calendarSelectedDay)
        : days.filter((d) => d.works.length > 0);

  const allVisibleWorks = baseVisibleDays.flatMap((d) => d.works || []);
  const visPubCount = allVisibleWorks.filter((w) => w.status === 'published' || w.status === 'restricted').length;
  const visPendingCount = allVisibleWorks.length - visPubCount;

  if (allVisibleWorks.length > 0) {
    root.appendChild(
      el('div', { class: 'cal-filter-bar' }, [
        el(
          'div',
          { class: 'seg filter-seg', role: 'tablist', 'aria-label': '排期状态筛选' },
          [
            ['all', `全部 ${allVisibleWorks.length}`],
            ['pending', `待发与定时 ${visPendingCount}`],
            ['published', `已上线 ${visPubCount}`],
          ].map(([fk, flabel]) =>
            el('button', {
              class: state.calendarStatusFilter === fk ? 'on' : '',
              type: 'button',
              role: 'tab',
              'aria-selected': state.calendarStatusFilter === fk ? 'true' : 'false',
              text: flabel,
              onClick: () => {
                state.calendarStatusFilter = fk;
                state.pagers.calendar.page = 1;
                renderRoute({ preserveScroll: true });
              },
            })
          )
        ),
      ])
    );
  }

  const dayEntries = baseVisibleDays.map((day) => {
    const filteredWorks = (day.works || []).filter((w) => {
      const isPub = w.status === 'published' || w.status === 'restricted';
      if (state.calendarStatusFilter === 'pending') return !isPub;
      if (state.calendarStatusFilter === 'published') return isPub;
      return true;
    });
    const sortedDayWorks = [...filteredWorks].sort((a, b) => {
      const ap = a.status === 'published' || a.status === 'restricted' ? 1 : 0;
      const bp = b.status === 'published' || b.status === 'restricted' ? 1 : 0;
      return ap - bp;
    });
    return { day, sortedDayWorks };
  });

  // When a status filter is active, hide any 0-count day completely; if all are 0, render ONE clean empty card.
  const nonEmptyEntries =
    state.calendarStatusFilter === 'all'
      ? dayEntries
      : dayEntries.filter((e) => e.sortedDayWorks.length > 0);

  if (nonEmptyEntries.length === 0) {
    const filterName = state.calendarStatusFilter === 'pending' ? '待发与定时' : '已上线';
    root.appendChild(
      el('div', { class: 'panel cal-filter-empty' }, [
        makeEmpty(
          `当前筛选「${filterName}」暂无排期稿件`,
          '该时间范围内没有处于此状态的稿件，可切回「全部」查看已排内容。',
          el('button', {
            class: 'btn btn-sm btn-soft',
            type: 'button',
            text: '查看全部排期',
            onClick: () => {
              state.calendarStatusFilter = 'all';
              state.pagers.calendar.page = 1;
              renderRoute({ preserveScroll: true });
            },
          })
        ),
      ])
    );
    return;
  }

  const calPg = state.pagers.calendar;
  const calTotalPages = Math.max(1, Math.ceil(nonEmptyEntries.length / calPg.pageSize));
  if (calPg.page > calTotalPages) calPg.page = calTotalPages;
  if (calPg.page < 1) calPg.page = 1;
  const pagedEntries = nonEmptyEntries.slice((calPg.page - 1) * calPg.pageSize, calPg.page * calPg.pageSize);
  const calPagerNode = renderPager({
    total: nonEmptyEntries.length,
    page: calPg.page,
    pageSize: calPg.pageSize,
    pageSizeOptions: [5, 10, 20],
    totalLabel: '天',
    id: 'pager-calendar',
    scrollTarget: '#cal-list-anchor',
    onChange: ({ page, pageSize, scrollTarget }) => {
      state.pagers.calendar.page = page;
      state.pagers.calendar.pageSize = pageSize;
      renderRoute({ scrollToList: scrollTarget });
    },
  });

  root.appendChild(
    el(
      'div',
      { class: 'cal-sections', id: 'cal-list-anchor' },
      pagedEntries.map(({ day, sortedDayWorks }) => {
        const dayMs = Date.parse(`${day.date}T00:00:00+08:00`);
        const daysLeft = Math.round((dayMs - todayMs) / 86400000);
        const dowText = weekNames[new Date(`${day.date}T12:00:00+08:00`).getDay()];
        const isToday = day.date === todayStr;
        const pubCnt = day.works.filter((w) => w.status === 'published' || w.status === 'restricted').length;
        const pendingCnt = day.works.length - pubCnt;
        return el('section', { class: isToday ? 'panel cal-section cal-today' : 'panel cal-section' }, [
          el('div', { class: 'cal-sec-head' }, [
            el('div', { class: 'cal-day-title' }, [
              el('h3', { text: `${day.date} ${dowText}` }),
              isToday ? el('span', { class: 'chip chip-info', text: '今天' }) : null,
              el('span', {
                class: 'muted',
                text: `共 ${day.works.length} 篇 · 已上线 ${pubCnt} 篇${pendingCnt > 0 ? ` · 待发/定时 ${pendingCnt} 篇` : ''}`,
              }),
            ]),
          ]),
          sortedDayWorks.length
            ? el(
                'div',
                { class: 'cal-list' },
                sortedDayWorks.map((w) => renderCalWorkRow(w, day.date, daysLeft))
              )
            : makeEmpty('这一天目前是空档', '可去「选题弹药库」挑一条素材转成选题，或把待发作品改期到这一天。'),
        ]);
      })
    )
  );
  if (calPagerNode) root.appendChild(calPagerNode);
}
