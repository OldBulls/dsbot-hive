/**
 * 作品详情抽屉/弹层视图（views/work-sheet.js）
 */
import { el, labelOf } from '../components/dom.js';
import { EDIT_WINDOW_STATE_LABELS, KB_STATE_LABELS, LINE_LABELS, RULE_LABELS } from '../components/i18n.js';
import { showToast, rescueToastFromDialog, restoreToastAfterDialogMutation } from '../components/toast.js';
import { closingDialogs, cancelDialogClosing, closeDialogWithAnimation, attachSheetDragToDismiss, openModalDialog } from '../components/dialog.js';
import { statusChip, levelChip, renderChip } from '../components/chip.js';
import { makeEmpty } from '../components/states.js';
import { cleanTitle, formatRuleDetail, formatActionErrorZh, formatReconcileSuggestionMeta } from '../components/format.js';
import { makePastelCard } from '../components/viz.js';
import { metricInputLabel, makeBrandLogo, resolveWorkCoverPath, getArticlePreviewLabel } from '../components/platforms.js';
import { state, withBusyButton, confirmDialog, apiFetch, assetUrl, refreshFaults, renderRoute } from '../components/api.js';

export function closeWorkDetailSheet({ clearSelected = true, immediate = false, fromDragY = 0, heldAnim = null } = {}) {
  const existing = document.getElementById('work-detail-sheet');
  if (existing) {
    const hadToast = rescueToastFromDialog(existing);
    closeDialogWithAnimation(existing, {
      remove: true,
      immediate,
      fromDragY,
      heldAnim,
      onClosed: () => restoreToastAfterDialogMutation(hadToast),
    });
  }
  if (clearSelected) {
    state.selectedWorkId = null;
  }
}

export async function openWorkDetailSheet(workId) {
  state.selectedWorkId = workId;
  state.workDetailDismissed = false;

  let dlg = document.getElementById('work-detail-sheet');
  if (dlg && (closingDialogs.has(dlg) || dlg.classList.contains('is-closing'))) {
    // 正在收起上一条作品详情时用户又点了另一条：立即终止旧收起并干净重建
    cancelDialogClosing(dlg);
    const hadClosingToast = rescueToastFromDialog(dlg);
    if (dlg.open) dlg.close();
    if (dlg.isConnected) dlg.remove();
    restoreToastAfterDialogMutation(hadClosingToast);
    dlg = null;
  }
  if (!dlg) {
    dlg = el('dialog', { id: 'work-detail-sheet', class: 'work-detail-sheet', 'aria-label': '作品详情与预检' });
    dlg.addEventListener('click', (ev) => {
      if (ev.target === dlg) closeWorkDetailSheet();
    });
    dlg.addEventListener('cancel', (ev) => {
      ev.preventDefault();
      closeWorkDetailSheet();
    });
    attachSheetDragToDismiss(dlg, ({ fromDragY, heldAnim } = {}) => {
      closeWorkDetailSheet({ fromDragY, heldAnim });
    });
    document.body.appendChild(dlg);
  }
  dlg.dataset.workId = String(workId);
  const hadLoadingToast = rescueToastFromDialog(dlg);
  dlg.replaceChildren(
    el('div', { class: 'sheet-handle', 'aria-hidden': 'true' }),
    el('div', { class: 'work-sheet-head' }, [
      el('div', { class: 'work-sheet-title-wrap' }, [
        el('strong', { text: '正在加载作品详情...' }),
      ]),
      el('button', {
        class: 'btn btn-sm work-sheet-close',
        type: 'button',
        'aria-label': '关闭详情',
        text: '关闭',
        onClick: () => closeWorkDetailSheet(),
      }),
    ]),
    el('div', { class: 'work-sheet-body' }, [
      el('div', { class: 'muted', text: '正在读取素材与 各项合规预检结果...' }),
    ])
  );
  openModalDialog(dlg);
  restoreToastAfterDialogMutation(hadLoadingToast);

  await renderWorkDetailIntoSheet(dlg, workId);
}

export async function renderWorkDetailIntoSheet(dlg, workId) {
  let detail;
  try {
    const res = await apiFetch(`/api/works/${encodeURIComponent(workId)}`);
    detail = res.data;
  } catch (err) {
    closeWorkDetailSheet();
    showToast(formatActionErrorZh('加载作品', err));
    return;
  }
  if (!document.body.contains(dlg)) return;
  const w = detail.work;
  const isAdmin = state.role === 'admin';
  const coverPath = resolveWorkCoverPath(w);

  const refreshSheetAndBg = async () => {
    await refreshFaults({ force: true });
    if (document.body.contains(dlg) && dlg.open) {
      await renderWorkDetailIntoSheet(dlg, w.id);
    }
    renderRoute({ preserveScroll: true });
  };

  const actions = [];
  const moreActions = [];
  if (isAdmin) {
    actions.push(
      el('button', {
        class: 'btn btn-sm btn-coral-outline',
        type: 'button',
        text: '重新检测',
        onClick: (ev) =>
          withBusyButton(ev.currentTarget, '检测中…', async () => {
            try {
              await apiFetch(`/api/works/${encodeURIComponent(w.id)}/check`, { method: 'POST', body: {} });
              showToast('已完成 各项合规检测');
              await refreshSheetAndBg();
            } catch (err) {
              showToast(formatActionErrorZh('检测', err));
            }
          }),
      })
    );
    if (w.status === 'idea') {
      actions.push(
        el('button', {
          class: 'btn btn-sm btn-soft',
          type: 'button',
          text: '取消选题',
          onClick: async (ev) => {
            const dispatchedNote = w.dispatched_to
              ? `这条已派给 ${w.dispatched_to}，取消后对方会找不到它（再改状态会报错）。`
              : '';
            const ok = await confirmDialog(
              '取消选题',
              `${dispatchedNote}将删除这条「选题中」的作品，并把知识库那条恢复成「未转选题」（退回灵感池）。删除后不可恢复，是否继续？`,
              '确认取消选题'
            );
            if (!ok) return;
            await withBusyButton(ev.currentTarget, '取消中…', async () => {
              try {
                await apiFetch(`/api/works/${encodeURIComponent(w.id)}/cancel-idea`, { method: 'POST', body: {} });
                showToast('已取消选题，已退回灵感池');
                closeWorkDetailSheet();
                await refreshFaults({ force: true });
                renderRoute({ preserveScroll: true });
              } catch (err) {
                showToast(formatActionErrorZh('取消选题', err));
              }
            });
          },
        })
      );
    }
    if (w.status === 'published' || w.status === 'restricted') {
      moreActions.push(
        el('button', {
          class: 'btn btn-sm',
          type: 'button',
          text: '复盘回流知识库',
          onClick: (ev) =>
            withBusyButton(ev.currentTarget, '回流中…', async () => {
              try {
                const { data } = await apiFetch(`/api/works/${encodeURIComponent(w.id)}/retro`, { method: 'POST', body: {} });
                showToast(data.kb_sync === 'done' ? '已回流至知识库' : '已进入离线补发队列');
                await refreshSheetAndBg();
              } catch (err) {
                showToast(formatActionErrorZh('回流', err));
              }
            }),
        })
      );
    }
    if (w.review_archived) {
      moreActions.push(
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
                showToast('已移回作品列表');
                await refreshSheetAndBg();
              } catch (err) {
                showToast(formatActionErrorZh('移回', err));
              }
            }),
        })
      );
    } else if (w.status === 'published' || w.status === 'restricted' || w.compliance_level === 'red' || w.compliance_level === 'yellow') {
      moreActions.push(
        el('button', {
          class: 'btn btn-sm',
          type: 'button',
          text: '归入复盘留档',
          onClick: async (ev) => {
            const btn = ev.currentTarget;
            const isPub = w.status === 'published' || w.status === 'restricted';
            const ok = await confirmDialog(
              '归入复盘留档',
              isPub
                ? '该作品已上线，归入「复盘留档」后不再出现在待修红灯列表，可在「复盘留档」标签随时查看或移回。是否继续？'
                : '将该作品归入「复盘留档」并暂不计入待修红灯，后续可随时移回列表。是否继续？',
              '确认归档'
            );
            if (!ok) return;
            await withBusyButton(btn, '归档中…', async () => {
              try {
                await apiFetch(`/api/works/${encodeURIComponent(w.id)}/review-archive`, {
                  method: 'POST',
                  body: {
                    archived: true,
                    note: isPub
                      ? '已上线历史作品，留作后续选题与合规复盘参考'
                      : '已手工归入复盘留档，暂不阻塞发稿流程',
                    edit_window_state: isPub ? 'published_locked' : '',
                  },
                });
                showToast('已归入复盘留档');
                await refreshSheetAndBg();
              } catch (err) {
                showToast(formatActionErrorZh('归档', err));
              }
            });
          },
        })
      );
    }
  }

  if (isAdmin) {
    if (w.review_archived) {
      actions.push(
        el('button', {
          class: 'btn btn-sm btn-soft',
          type: 'button',
          text: '已自动归档 · 查看原因',
          onClick: () => {
            showToast('归档原因：' + (w.review_note || '已上线，合规项转复盘留档'));
          },
        })
      );
    } else if (w.kb_sync_state === 'synced' || w.kb_retro_job_id) {
      actions.push(
        el('button', {
          class: 'btn btn-sm btn-soft',
          type: 'button',
          text: '已回流知识库 · 查看复盘卡',
          onClick: () => {
            showToast('复盘卡已写入知识库');
          },
        })
      );
    }
  }

  const left = el('div', null, [
    el('div', { class: 'muted mb-8', text: `变现线：${labelOf(LINE_LABELS, w.line, '未分类')} · 计划日期：${w.plan_date || '未排期'} · 知识库同步：${labelOf(KB_STATE_LABELS, w.kb_sync_state, '未回流')}` }),
  ]);

  if (w.review_archived) {
    left.appendChild(
      el(
        'div',
        { class: 'mb-12' },
        makePastelCard(
          'sky',
          'history',
          `已归入复盘留档 · ${labelOf(EDIT_WINDOW_STATE_LABELS, w.edit_window_state, '复盘留档')}`,
          w.review_note || '历史作品已留档，不计入待修红灯。'
        )
      )
    );
  } else if (w.status === 'published' && w.compliance_level === 'red' && w.edit_window_state === 'editable') {
    left.appendChild(
      el(
        'div',
        { class: 'mb-12' },
        makePastelCard(
          'amber',
          'alert',
          '可二次编辑（上线 3 天窗口内）',
          '该作品已上线但存在合规红灯，仍在 3 天二次编辑窗口内，请前往对应平台创作者后台修改；超过窗口后将自动归入复盘留档。'
        )
      )
    );
  }

  if (!w.review_archived && w.status !== 'published' && w.status !== 'restricted') {
    if (w.ledger_missing === true) {
      left.appendChild(
        el(
          'div',
          { class: 'mb-12' },
          makePastelCard(
            'amber',
            'alert',
            '台账待核缺账',
            '该过往在产稿当前未在发布台账中查到，已受保护未自动作废并继续计入逾期；请核对是否补录台账、手动确认已发布或归档。'
          )
        )
      );
    }
    const suggMeta = formatReconcileSuggestionMeta(w.reconcile_suggestion);
    if (suggMeta) {
      const detailDesc = suggMeta.candLines.length
        ? `${suggMeta.reasonText}。候选：${suggMeta.candLines.join('；')}`
        : suggMeta.reasonText;
      left.appendChild(
        el(
          'div',
          { class: 'mb-12' },
          makePastelCard(
            suggMeta.kind === 'possible_published' ? 'sky' : 'amber',
            suggMeta.kind === 'possible_published' ? 'spark' : 'alert',
            `台账对账建议 · ${suggMeta.chipLabel}`,
            detailDesc
          )
        )
      );
    }
  }

  if (w.url) {
    left.appendChild(
      el('div', { class: 'mb-8' }, [
        el('a', {
          class: 'btn btn-sm',
          href: w.url,
          target: '_blank',
          rel: 'noopener noreferrer',
          'data-ego-open': '1',
          text: '打开已上线作品链接',
        }),
      ])
    );
  }

  // Record-live form (manual publish recording — NEVER auto-publishes!)
  if (isAdmin) {
    const viewLabel = metricInputLabel(w.platform);
    const urlInp = el('input', {
      type: 'url',
      class: 'inp-wide',
      placeholder: '粘贴官方后台发布后的正式链接',
      value: w.url || '',
    });
    const viewsInp = el('input', { type: 'number', min: '0', placeholder: `${viewLabel}（选填）` });
    const likesInp = el('input', { type: 'number', min: '0', placeholder: '点赞数（选填）' });
    const commentsInp = el('input', { type: 'number', min: '0', placeholder: '评论数（选填）' });
    const formGrid = el('div', { class: 'record-live-form' }, [
      el('div', { class: 'field full' }, [
        el('label', { text: '已发布正式链接' }),
        urlInp,
      ]),
      el('div', { class: 'field' }, [
        el('label', { text: `${viewLabel}（选填）` }),
        viewsInp,
      ]),
      el('div', { class: 'field' }, [
        el('label', { text: '点赞数（选填）' }),
        likesInp,
      ]),
      el('div', { class: 'field' }, [
        el('label', { text: '评论数（选填）' }),
        commentsInp,
      ]),
      el('div', { class: 'record-live-submit' }, [
        el('button', {
          class: 'btn btn-coral',
          type: 'button',
          text: '保存上线信息',
          onClick: (ev) => {
            const liveUrl = urlInp.value.trim();
            if (!liveUrl) {
              showToast('请先粘贴正式链接');
              return;
            }
            const body = { url: liveUrl };
            if (viewsInp.value !== '' || likesInp.value !== '' || commentsInp.value !== '') {
              body.metrics = {
                views: Number(viewsInp.value || 0),
                likes: Number(likesInp.value || 0),
                comments: Number(commentsInp.value || 0),
              };
            }
            withBusyButton(ev.currentTarget, '保存中…', async () => {
              try {
                await apiFetch(`/api/works/${encodeURIComponent(w.id)}/record-live`, {
                  method: 'POST',
                  headers: { 'If-Match': `"${w.version}"` },
                  body,
                });
                showToast('已保存上线信息');
                await refreshSheetAndBg();
              } catch (err) {
                showToast(formatActionErrorZh('保存', err));
              }
            });
          },
        }),
      ]),
    ]);

    const isAlreadyLive = w.status === 'published' || w.status === 'restricted';
    if (isAlreadyLive) {
      left.appendChild(
        el('details', { class: 'record-live-collapse mb-12' }, [
          el('summary', { class: 'record-live-summary' }, [
            el('div', { class: 'flex-row' }, [
              el('strong', { text: '更新正式链接与最新数据' }),
              el('span', { class: 'muted', text: '作品已上线，如需补录或更新播放/点赞/评论可展开' }),
            ]),
            el('span', { class: 'record-live-caret', text: '展开编辑' }),
          ]),
          el('div', { class: 'record-live-body' }, [formGrid]),
        ])
      );
    } else {
      left.appendChild(
        el('div', { class: 'record-live-box mb-12' }, [
          el('div', { class: 'ph' }, [
            el('h3', { text: '回填上线信息' }),
            el('span', { class: 'note', text: '手动发完后回填正式链接与最新数据' }),
          ]),
          formGrid,
        ])
      );
    }
  }

  if (w.video_path) {
    const videoEl = el('video', { class: 'media-video', controls: true, preload: 'metadata', src: assetUrl(w.video_path) });
    left.appendChild(el('div', { class: 'mb-12' }, videoEl));
    if (detail.chapters && Array.isArray(detail.chapters.chapters)) {
      left.appendChild(
        el('div', { class: 'mb-12' }, [
          el('div', { class: 'muted', text: '原生章节跳转' }),
          el(
            'div',
            { class: 'chapter-list' },
            detail.chapters.chapters.map((ch) =>
              el('button', {
                class: 'btn btn-sm',
                type: 'button',
                text: `${ch.start_time} ${ch.title}`,
                onClick: () => {
                  videoEl.currentTime = Number(ch.start_seconds || 0);
                  videoEl.play().catch(() => {});
                },
              })
            )
          ),
        ])
      );
    }
  }

  if (coverPath) {
    left.appendChild(
      el('div', { class: 'mb-12' }, [
        el('div', { class: 'muted mb-8', text: '封面预览' }),
        el('img', { class: 'media-img', src: assetUrl(coverPath), alt: '封面预览' }),
      ])
    );
  }

  if (w.wechat_html_path) {
    const previewLabel = getArticlePreviewLabel();
    left.appendChild(el('div', { class: 'muted mb-8', text: `${previewLabel} HTML 沙盒预览（严格无脚本隔离 · 已内联本地配图）` }));
    left.appendChild(el('iframe', { class: 'wechat-iframe', sandbox: '', src: `/api/preview/wechat/${encodeURIComponent(w.id)}`, title: `${previewLabel} HTML 预览` }));
  }

  const checklist = w.compliance && Array.isArray(w.compliance.checklist) ? w.compliance.checklist : [];
  const review = {
    unchecked:['muted','尚未复检'], pass:['good','复检通过'], warn:['warn','需要复核'], fail:['crit','复检未通过']
  }[w.risk_review_state] || ['muted','尚未复检'];
  const right = el('div', null, [
    el('div', { class: 'ph' }, [
      el('h3', { text: '合规预检清单' }),
      el('div', { class: 'flex-row' }, [
        levelChip(w),
        isAdmin
          ? el('button', {
              class: 'btn btn-sm btn-soft',
              type: 'button',
              text: '修复红黄灯',
              onClick: (ev) =>
                withBusyButton(ev.currentTarget, '修复中…', async () => {
                  try {
                    const { data } = await apiFetch(`/api/works/${encodeURIComponent(w.id)}/fix-compliance`, {
                      method: 'POST',
                      body: {},
                    });
                    if (data.fixed) showToast('已重跑机器预检，请核对语义复检结果');
                    else showToast(`还有 ${Array.isArray(data.remaining) ? data.remaining.length : 0} 项待处理，见合规预检清单`);
                    await refreshSheetAndBg();
                  } catch (err) {
                    showToast(formatActionErrorZh('修复', err));
                  }
                }),
            })
          : null,
      ]),
    ]),
    el('div', {class:'row-item mb-12'}, [
      el('div',null,[
        el('strong',{text:'语义复检'}),
        el('div',{class:'muted',text:w.risk_review_note || '机器预检后，请独立复核文案与画面。'}),
        w.risk_review_at ? el('div',{class:'muted',text:new Date(w.risk_review_at).toLocaleString('zh-CN')}) : null,
      ]),
      renderChip({tone:review[0],text:review[1],className:review[0]==='good' ? 'chip-ok' : ''}),
    ]),
    el('details', { class: 'rule-legend-fold mb-12' }, [
      el('summary', { class: 'rule-legend-sum' }, [
        el('span', { class: 'rule-legend-brief', text: '机器预检与语义复检都通过后才可预填' }),
        el('span', { class: 'rule-legend-q', text: '说明 ?' }),
      ]),
      el('div', { class: 'rule-legend-body' }, [
        el('div', { text: '• 绿灯表示机器检查通过，仍须语义复检。最终发布由本人操作。' }),
        el('div', { text: '• 黄灯请逐项核对语境与图片，确认后记录复检结论。' }),
        el('div', { text: '• 红灯拦截：待发作品自动拦截交 AI 改稿重检；已上线历史红灯仅作复盘留档。' }),
      ]),
    ]),
    el(
      'div',
      { class: 'stack' },
      checklist.length
        ? checklist.map((r) =>
            el('div', { class: 'row-item' }, [
              el('div', null, [
                el('strong', { text: labelOf(RULE_LABELS, r.item, '合规检查') }),
                el('div', { class: 'muted', text: formatRuleDetail(r.detail) }),
              ]),
              levelChip(r.status),
            ])
          )
        : makeEmpty('尚未运行预检', '点击上方「重新检测」运行 各项规则。')
    ),
  ]);

  const hadToastBeforeSwap = rescueToastFromDialog(dlg);
  dlg.replaceChildren(
    el('div', { class: 'sheet-handle', 'aria-hidden': 'true' }),
    el('div', { class: 'work-sheet-head' }, [
      el('div', { class: 'work-sheet-title-wrap' }, [
        makeBrandLogo(w.platform, 'md'),
        el('h3', { class: 'work-sheet-title', text: cleanTitle(w.title) }),
        statusChip(w),
      ]),
      el('button', {
        class: 'btn btn-sm work-sheet-close',
        type: 'button',
        'aria-label': '关闭详情',
        text: '关闭',
        onClick: () => closeWorkDetailSheet(),
      }),
    ]),
    el('div', { class: 'work-sheet-body' }, [
      actions.length ? el('div', { class: 'work-sheet-actions mb-12' }, actions) : null,
      moreActions.length
        ? el('details', { class: 'work-more-actions mb-12' }, [
            el('summary', { class: 'work-more-summary' }, [
              el('span', { text: '更多操作' }),
              el('span', { class: 'work-more-hint', text: '已上线作品默认自动处理，需要时可手动兜底' }),
            ]),
            el('div', { class: 'work-more-body' }, moreActions),
          ])
        : null,
      el('div', { class: 'ephero' }, [left, right]),
    ])
  );
  restoreToastAfterDialogMutation(hadToastBeforeSwap);
}
