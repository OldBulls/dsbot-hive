/**
 * 问答与线索视图（views/qa.js）
 */
import { el, labelOf } from '../components/dom.js';
import { LEAD_INTENT_LABELS, LEAD_KIND_LABELS, LEAD_STATUS_LABELS, PLATFORM_LABELS, QUESTION_STATUS_LABELS } from '../components/i18n.js';
import { showToast } from '../components/toast.js';
import { renderPager } from '../components/pager.js';
import { cleanTitle, formatActionErrorZh } from '../components/format.js';
import { makeIconTile } from '../components/viz.js';
import { makeBrandLogo, getLeadFormVariants, getQaQuestionColLabel, getQaPageLabel } from '../components/platforms.js';
import { state, withBusyButton, apiFetch, makeMobileTopicSeg, renderRoute } from '../components/api.js';

export async function renderQa(root) {
  const [qRes, lRes] = await Promise.all([
    apiFetch(`/api/qa/questions?pool=${encodeURIComponent(state.qaPool)}`),
    apiFetch('/api/leads'),
  ]);
  const questions = qRes.data.items || [];
  const leads = lRes.data.items || [];
  const isAdmin = state.role === 'admin';

  root.appendChild(makeMobileTopicSeg('qa'));
  root.appendChild(
    el('div', { class: 'page-head' }, [
      el('div', null, [
        el('h1', { class: 'h1', text: getQaPageLabel() }),
        el('p', { class: 'lead', text: '先抢哪道题、哪条评论该回' }),
      ]),
      el('div', { class: 'seg filter-seg' }, [
        el('button', {
          class: state.qaPool === 'main' ? 'on' : '',
          type: 'button',
          text: '主攻题池',
          onClick: () => {
            state.qaPool = 'main';
            state.pagers.qaQuestions.page = 1;
            renderRoute({ preserveScroll: true });
          },
        }),
        el('button', {
          class: state.qaPool === 'backup' ? 'on' : '',
          type: 'button',
          text: '备选题池',
          onClick: () => {
            state.qaPool = 'backup';
            state.pagers.qaQuestions.page = 1;
            renderRoute({ preserveScroll: true });
          },
        }),
      ]),
    ])
  );

  const qPg = state.pagers.qaQuestions;
  const qTotalPages = Math.max(1, Math.ceil(questions.length / qPg.pageSize));
  if (qPg.page > qTotalPages) qPg.page = qTotalPages;
  if (qPg.page < 1) qPg.page = 1;
  const pagedQuestions = questions.slice((qPg.page - 1) * qPg.pageSize, qPg.page * qPg.pageSize);
  const qPagerNode = renderPager({
    total: questions.length,
    page: qPg.page,
    pageSize: qPg.pageSize,
    pageSizeOptions: [10, 20, 50],
    id: 'pager-qa-questions',
    scrollTarget: '#qa-questions-anchor',
    onChange: ({ page, pageSize, scrollTarget }) => {
      state.pagers.qaQuestions.page = page;
      state.pagers.qaQuestions.pageSize = pageSize;
      renderRoute({ scrollToList: scrollTarget });
    },
  });

  // Questions table with inline status selector for admin
  const qRows = pagedQuestions.map((q) => {
    const scoreCls = Number(q.blue_ocean_score) >= 80 ? 'chip-green' : 'chip-info';
    let statusCell;
    if (isAdmin) {
      const initStatus = q.status || 'todo';
      let lastStatus = initStatus;
      const sel = el(
        'select',
        {
          class: 'sel-compact',
          'data-status': initStatus,
          'aria-label': '题池状态',
          onChange: async () => {
            const nextStatus = sel.value;
            sel.setAttribute('data-status', nextStatus);
            try {
              await apiFetch(`/api/qa/questions/${encodeURIComponent(q.question_id)}`, {
                method: 'PATCH',
                body: { status: nextStatus },
              });
              lastStatus = nextStatus;
              showToast(`已更新为「${labelOf(QUESTION_STATUS_LABELS, nextStatus)}」`);
            } catch (err) {
              sel.value = lastStatus;
              sel.setAttribute('data-status', lastStatus);
              showToast(formatActionErrorZh('更新状态', err));
              renderRoute();
            }
          },
        },
        ['todo', 'drafting', 'draft_ready', 'answered', 'skip'].map((st) =>
          el('option', { value: st, selected: q.status === st, text: labelOf(QUESTION_STATUS_LABELS, st) })
        )
      );
      statusCell = el('td', { 'data-label': '状态' }, sel);
    } else {
      statusCell = el(
        'td',
        { 'data-label': '状态' },
        el('span', {
          class: `chip ${q.status === 'answered' ? 'chip-green' : 'chip-info'}`,
          text: labelOf(QUESTION_STATUS_LABELS, q.status, '待撰写'),
        })
      );
    }

    return el('tr', null, [
      el('td', { 'data-label': '蓝海分' }, el('span', { class: `chip ${scoreCls}`, text: String(q.blue_ocean_score) })),
      el(
        'td',
        { 'data-label': getQaQuestionColLabel(), 'data-col': 'question' },
        q.url
          ? el('a', {
              href: q.url,
              target: '_blank',
              rel: 'noopener noreferrer',
              'data-ego-open': '1',
              text: cleanTitle(q.title),
            })
          : el('span', { text: cleanTitle(q.title) })
      ),
      el('td', { 'data-label': '浏览 / 回答', text: `${q.views} / ${q.answers}` }),
      el('td', { 'data-label': '变现线', text: q.line || q.line_raw || '未分类' }),
      statusCell,
    ]);
  });

  root.appendChild(
    el('section', { class: 'panel mb-12', id: 'qa-questions-anchor' }, [
      el('div', { class: 'ph' }, [
        el('div', { class: 'flex-row' }, [
          makeIconTile('spark', 'sky'),
          el('h3', { text: `蓝海题池（${questions.length} 题）` }),
        ]),
        el('span', { class: 'note', text: '高浏览 / 低回答优先' }),
      ]),
      el('div', { class: 'tw qa-compact-tw' }, [
        el('table', null, [
          el('thead', null, el('tr', null, ['蓝海分', getQaQuestionColLabel(), '浏览 / 回答', '变现线', '状态'].map((h) => el('th', { text: h })))),
          el('tbody', null, qRows),
        ]),
      ]),
      qPagerNode,
    ])
  );

  // Leads section + collapsible manual add form
  const leadsChildren = [
    el('div', { class: 'ph' }, [
      el('div', { class: 'flex-row' }, [
        makeIconTile('bolt', 'amber'),
        el('h3', { text: `高意向线索箱` }),
        el('span', { class: leads.length > 0 ? 'chip chip-info' : 'chip chip-muted', text: `${leads.length} 条` }),
      ]),
      el('span', { class: 'note', text: '口语回复经红线过滤后方可一键复制' }),
    ]),
  ];

  if (isAdmin) {
    const platSel = el(
      'select',
      { 'aria-label': '平台' },
      getLeadFormVariants().map((p) =>
        el('option', { value: p, text: labelOf(PLATFORM_LABELS, p, p) })
      )
    );
    const authorInp = el('input', { type: 'text', placeholder: '例如：某知识付费讲师 / 昵称' });
    const contentInp = el('input', { type: 'text', placeholder: '粘贴对方的评论或私信原文' });
    const replyInp = el('input', { type: 'text', placeholder: '填写建议口语回复（提交时自动过红线检查）' });
    const leadForm = el('div', { class: 'lead-form' }, [
      el('div', { class: 'field' }, [el('label', { text: '来源平台' }), platSel]),
      el('div', { class: 'field' }, [el('label', { text: '用户昵称' }), authorInp]),
      el('div', { class: 'field full' }, [el('label', { text: '评论或私信原文' }), contentInp]),
      el('div', { class: 'field full' }, [el('label', { text: '建议回复（自动过红线检查）' }), replyInp]),
      el('div', { class: 'lead-form-foot full' }, [
        el('button', {
          class: 'btn btn-coral',
          type: 'button',
          text: '保存并新增线索',
          onClick: (ev) =>
            withBusyButton(ev.currentTarget, '保存中…', async () => {
              try {
                await apiFetch('/api/leads', {
                  method: 'POST',
                  body: {
                    platform: platSel.value,
                    kind: 'comment',
                    author_display: authorInp.value.trim(),
                    content: contentInp.value.trim(),
                    intent: 'other',
                    suggested_reply: replyInp.value.trim(),
                  },
                });
                showToast('已新增线索');
                await renderRoute();
              } catch (err) {
                showToast(formatActionErrorZh('新增线索', err));
              }
            }),
        }),
      ]),
    ]);

    leadsChildren.push(
      el('details', { class: 'record-live-collapse mb-8' }, [
        el('summary', { class: 'record-live-summary' }, [
          el('div', { class: 'flex-row' }, [
            el('strong', { text: '手动录入高意向线索' }),
            el('span', { class: 'muted', text: '遇到私信或评论可随时手录' }),
          ]),
          el('span', { class: 'record-live-caret', text: '展开录入' }),
        ]),
        el('div', { class: 'record-live-body' }, [leadForm]),
      ])
    );
  }

  if (!leads.length) {
    leadsChildren.push(
      el('div', {
        class: 'empty-inline',
        text: '暂时没有新线索 · 社媒巡检每日 21:30 自动捕获高意向评论与私信入箱',
      })
    );
  } else {
    const lPg = state.pagers.qaLeads;
    const lTotalPages = Math.max(1, Math.ceil(leads.length / lPg.pageSize));
    if (lPg.page > lTotalPages) lPg.page = lTotalPages;
    if (lPg.page < 1) lPg.page = 1;
    const pagedLeads = leads.slice((lPg.page - 1) * lPg.pageSize, lPg.page * lPg.pageSize);
    const lPagerNode = renderPager({
      total: leads.length,
      page: lPg.page,
      pageSize: lPg.pageSize,
      pageSizeOptions: [10, 20, 50],
      id: 'pager-qa-leads',
      scrollTarget: '#qa-leads-anchor',
      onChange: ({ page, pageSize, scrollTarget }) => {
        state.pagers.qaLeads.page = page;
        state.pagers.qaLeads.pageSize = pageSize;
        renderRoute({ scrollToList: scrollTarget });
      },
    });
    leadsChildren.push(
      el(
        'div',
        { class: 'stack' },
        pagedLeads.map((l) => {
          const btns = [];
          if (l.reply_ok) {
            btns.push(
              el('button', {
                class: 'btn btn-sm',
                type: 'button',
                text: '复制回复',
                onClick: () => {
                  navigator.clipboard?.writeText(l.suggested_reply || '').then(
                    () => showToast('已复制口语回复'),
                    () => showToast('复制失败')
                  );
                },
              })
            );
          }
          if (isAdmin) {
            btns.push(
              el('button', {
                class: 'btn btn-sm',
                type: 'button',
                text: '标为已回复',
                onClick: (ev) =>
                  withBusyButton(ev.currentTarget, '更新中…', async () => {
                    try {
                      await apiFetch(`/api/leads/${encodeURIComponent(l.id)}`, { method: 'PATCH', body: { status: 'replied' } });
                      showToast('已标为已回复');
                      await renderRoute();
                    } catch (err) {
                      showToast(formatActionErrorZh('更新状态', err));
                    }
                  }),
              }),
              el('button', {
                class: 'btn btn-sm btn-coral',
                type: 'button',
                text: '标为已转化',
                onClick: (ev) =>
                  withBusyButton(ev.currentTarget, '更新中…', async () => {
                    try {
                      await apiFetch(`/api/leads/${encodeURIComponent(l.id)}`, { method: 'PATCH', body: { status: 'converted' } });
                      showToast('已标为已转化');
                      await renderRoute();
                    } catch (err) {
                      showToast(formatActionErrorZh('更新状态', err));
                    }
                  }),
              })
            );
          }
          const stChipCls =
            l.status === 'converted' ? 'chip chip-green' : l.status === 'replied' ? 'chip chip-info' : 'chip chip-yellow';
          return el('article', { class: 'lead-card' }, [
            el('div', { class: 'lead-card-top' }, [
              el('div', { class: 'flex-row' }, [
                makeBrandLogo(l.platform, 'sm'),
                el('strong', { text: `${l.author_display} · ${labelOf(LEAD_KIND_LABELS, l.kind)} · ${labelOf(LEAD_INTENT_LABELS, l.intent)}` }),
              ]),
              el('span', { class: stChipCls, text: labelOf(LEAD_STATUS_LABELS, l.status) }),
            ]),
            el('div', { text: l.content }),
            el('div', { class: 'lead-reply-box', text: `建议口语回复：${l.suggested_reply}` }),
            el('div', { class: 'flex-row' }, btns),
          ]);
        })
      )
    );
    if (lPagerNode) leadsChildren.push(lPagerNode);
  }

  root.appendChild(el('section', { class: 'panel', id: 'qa-leads-anchor' }, leadsChildren));
}
