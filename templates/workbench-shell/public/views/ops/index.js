/**
 * 通道与运维主视图（views/ops/index.js）
 */
import { el, labelOf } from '../../components/dom.js';
import { BREAKER_STATE_LABELS, KB_STATE_LABELS, LOGIN_SESSION_STATE_LABELS, SOURCE_LABELS, SYNC_RUN_STATUS_LABELS, describeCodeZh } from '../../components/i18n.js';
import { showToast } from '../../components/toast.js';
import { makeEmpty } from '../../components/states.js';
import { scrollAnchorIntoView, renderPager } from '../../components/pager.js';
import { safeTruncate, fmtTime, fmtHHMM, formatActionErrorZh, kbRecoveryLabel, formatOpsActionTitle } from '../../components/format.js';
import { makeIconTile } from '../../components/viz.js';
import { makeBrandLogo, getSyncFamilies, getQuickOpenFamilies, getEgoLiteDownloadUrl } from '../../components/platforms.js';
import { state, withBusyButton, confirmDialog, apiFetch, bindHorizontalScrollFade, renderFaultBanner, refreshFaults, renderRoute } from '../../components/api.js';
import { openQrFlowDialog } from './gather.js';
import { flushVideoKeywordsSave, buildVideoModeCard, buildMediaIngestCard } from './engine.js';
import { buildAttentionCenterCard, buildAutomationCard, buildHeartbeatsCard } from './todo.js';

let autoWatchTimer = null;
let autoNextTimer = null;

export function stopAutoWatch() {
  if (autoWatchTimer) { clearInterval(autoWatchTimer); autoWatchTimer = null; }
  if (autoNextTimer) { clearTimeout(autoNextTimer); autoNextTimer = null; }
}

// —— 运维页三分段（待办 / 采集 / 引擎）状态与监听器生命周期 ——
const OPS_SEG_STORAGE_KEY = 'wb-ops-active-seg';
const OPS_SEGS = [
  { id: 'todo', label: '待办' },
  { id: 'gather', label: '采集' },
  { id: 'engine', label: '引擎' },
];
const OPS_ANCHOR_TO_SEG = {
  'card-alerts': 'todo',
  'att-sec-human': 'todo',
  'att-sec-auto': 'todo',
  'att-sec-resolved': 'todo',
  'card-media-ingest': 'gather',
  'card-video': 'gather',
  'vm-keywords-editor': 'gather',
  'vm-daily-cap-bar': 'gather',
  'vm-private-policy': 'gather',
  'vm-spot-watch': 'gather',
  'card-kb': 'engine',
  'card-automation': 'engine',
  'card-heartbeats': 'engine',
  'card-outbox': 'engine',
  'card-import': 'engine',
  'card-jobs': 'engine',
  'card-red-schedule': 'engine',
  'card-actions': 'engine',
};
let opsSegBinding = null;

function readStoredOpsSeg() {
  try {
    const v = typeof localStorage !== 'undefined' ? localStorage.getItem(OPS_SEG_STORAGE_KEY) : null;
    if (v && OPS_SEGS.some((s) => s.id === v)) return v;
  } catch {
    // 忽略存储受限异常
  }
  return 'todo';
}

function writeStoredOpsSeg(segId) {
  try {
    if (typeof localStorage !== 'undefined' && OPS_SEGS.some((s) => s.id === segId)) {
      localStorage.setItem(OPS_SEG_STORAGE_KEY, segId);
    }
  } catch {
    // 忽略存储受限异常
  }
}

export function stopOpsSegListeners() {
  if (opsSegBinding && typeof opsSegBinding.detach === 'function') {
    opsSegBinding.detach();
  }
}

export function resumeOpsSegListeners() {
  if (opsSegBinding && typeof opsSegBinding.attach === 'function') {
    opsSegBinding.attach();
  }
}

export function patchAutoPanel(auto) {
  if (!auto) return;
  const setText = (id, text) => { const n = document.getElementById(id); if (n) n.textContent = text; };
  setText('auto-next', auto.next_run_at ? fmtHHMM(auto.next_run_at) : '—');
  setText('auto-lastms', auto.last_tick_ms === null || auto.last_tick_ms === undefined ? '—' : `${auto.last_tick_ms} ms`);
  setText('auto-backlog', `${auto.outbox_backlog ?? 0} 条`);
  setText('auto-observed', `${auto.observed_count ?? 0} 条`);
  const kbLabel = kbRecoveryLabel(auto.kb_recovery);
  const kbNode = document.getElementById('auto-kb');
  if (kbNode) kbNode.textContent = `知识库 · ${kbLabel}`;
  const chips = document.getElementById('auto-chips');
  if (chips) {
    const counts = auto.last_counts || {};
    const pairs = auto.last_run_at
      ? [['检查', counts.checked ?? 0], ['24h 取样', counts.sampled24 ?? 0], ['72h 取样', counts.sampled72 ?? 0],
         ['复盘卡', counts.retroQueued ?? 0], ['归档', counts.archived ?? 0], ['降噪', counts.observing ?? 0]]
      : [['尚未执行过', '']];
    chips.replaceChildren();
    for (const [label, value] of pairs) {
      chips.appendChild(el('span', { class: 'vm-auto-chip', text: value === '' ? label : `${label} ${value}` }));
    }
  }
  const recChips = document.getElementById('auto-reconcile-chips');
  if (recChips) {
    const rec = auto.ledger_reconcile || null;
    const recPairs =
      rec && rec.ran_at
        ? [
            [`台账对账 ${fmtTime(rec.ran_at)}`, ''],
            ['检查', rec.checked ?? 0],
            ['转已发', rec.updated ?? 0],
            ['作废', rec.voided ?? 0],
            ['待核缺账', rec.ledger_missing ?? 0],
            ...(Number(rec.suggested || 0) > 0 ? [['疑似已发', rec.suggested]] : []),
            ...(rec.void_blocked ? [['作废暂停', '']] : []),
          ]
        : [['台账对账 · 尚未执行', '']];
    recChips.replaceChildren();
    for (const [label, value] of recPairs) {
      recChips.appendChild(el('span', { class: 'vm-auto-chip', text: value === '' ? label : `${label} ${value}` }));
    }
  }
}

export function startAutoWatch() {
  stopAutoWatch();
  // 每 30 秒拉一次；后端每分钟巡检一次，30 秒足够让「下次检查」不滞后
  const pull = async () => {
    if (state.activeRoute !== 'ops') { stopAutoWatch(); return; }
    try {
      const { data } = await apiFetch('/api/ops/automation');
      state.opsAutomation = data;
      patchAutoPanel(data);
    } catch { /* 网络抖动忽略，下一轮再试 */ }
  };
  // 固定 30 秒兜底
  autoWatchTimer = setInterval(pull, 30000);
  // 下次检查一到就补拉一次：避免「巡检刚跑完、面板还要再等 30 秒」
  if (autoNextTimer) clearTimeout(autoNextTimer);
  const due = state.opsAutomation && state.opsAutomation.next_run_at;
  if (due) {
    const wait = Math.max(1500, Number(due) - Date.now() + 1500);
    if (wait < 120000) autoNextTimer = setTimeout(pull, wait);
  }
}

export async function renderOps(root, anchor, { isStale = () => false } = {}) {
  const isAdmin = state.role === 'admin';
  let fetchedAutomation;
  if (!state.opsAutomation) {
    try {
      const { data } = await apiFetch('/api/ops/automation');
      fetchedAutomation = data;
    } catch {
      fetchedAutomation = null;
    }
    if (isStale()) return null;
  }

  root.appendChild(
    el('div', { class: 'page-head' }, [
      el('div', null, [
        el('h1', { class: 'h1', text: '通道与运维' }),
        el('p', { class: 'lead', text: '提醒中心、全网一键入库、采集通道与系统状态' }),
      ]),
      el('button', {
        class: 'btn btn-sm',
        type: 'button',
        text: '刷新全部状态',
        onClick: (ev) =>
          withBusyButton(ev.currentTarget, '刷新中…', async () => {
            try {
              const res = await refreshFaults({ force: true });
              if (res && !res.ok) {
                showToast(formatActionErrorZh('刷新状态', res.error));
                return;
              }
              await renderRoute({ preserveScroll: true });
              showToast('状态已刷新');
            } catch (err) {
              showToast(formatActionErrorZh('刷新状态', err));
            }
          }),
      }),
    ])
  );

  // 知识库偶尔重启（1–3 秒）时，通道状态会瞬间读不到。这里先自动重试两轮，
  // 只有确实拿不到才落到「读取失败」卡片，避免用户正好撞上重启窗口以为坏了。
  const fetchWithSoftRetry = async (path, delays = [1200, 2800]) => {
    let lastErr = null;
    for (let i = 0; i <= delays.length; i += 1) {
      if (isStale()) return null;
      try {
        return await apiFetch(path);
      } catch (err) {
        lastErr = err;
        if (i < delays.length && !isStale()) await new Promise((r) => setTimeout(r, delays[i]));
      }
    }
    throw lastErr || new Error('读取失败');
  };

  // Independent parallel card loads (§1.3: one card failing never breaks others)
  const vmFetchedAt = Date.now();
  const [attRes, vmRes, syncRes, sysRes, jobsRes, actionsRes, redSchedRes, mediaRecentRes] =
    await Promise.allSettled([
      apiFetch('/api/ops/attention'),
      apiFetch('/api/ops/video-mode'),
      fetchWithSoftRetry('/api/ops/sync'),
      apiFetch('/api/system/health'),
      apiFetch('/api/ops/jobs'),
      apiFetch('/api/ops/actions'),
      apiFetch('/api/ops/red-check-schedule'),
      apiFetch('/api/ops/ingest/media-url/recent'),
    ]);

  // 过期渲染立即退出：不写 state、不动监听、不建冗余 DOM
  if (isStale()) return null;

  const attData = attRes.status === 'fulfilled' ? attRes.value.data : state.attention;
  const humanCount = Array.isArray(attData?.human) ? attData.human.length : 0;
  const vmData = vmRes.status === 'fulfilled' ? vmRes.value.data : null;
  const ytdlpInfo = syncRes.status === 'fulfilled' ? syncRes.value?.data?.yt_dlp || null : null;
  const recentMediaItems =
    mediaRecentRes.status === 'fulfilled' ? mediaRecentRes.value.data?.items || [] : [];
  const egoInfo = syncRes.status === 'fulfilled' ? syncRes.value?.data?.ego_lite || null : null;
  const syncData = syncRes.status === 'fulfilled' ? syncRes.value?.data?.platforms || {} : null;
  const sys = sysRes.status === 'fulfilled' ? sysRes.value.data : null;
  const jItems = jobsRes.status === 'fulfilled' ? jobsRes.value.data?.items || [] : null;
  const importRuns = actionsRes.status === 'fulfilled' ? actionsRes.value.data?.import_runs || [] : [];
  const actionItems = actionsRes.status === 'fulfilled' ? actionsRes.value.data?.items || [] : [];
  const savedSched =
    redSchedRes.status === 'fulfilled' && redSchedRes.value?.data
      ? redSchedRes.value.data
      : { enabled: true, times: ['09:00', '18:00'], last_run_at: null, default_synced: true };

  // 三段按需构建并缓存节点（切换只替换显示，不重发接口）
  const buildTodoNodes = () => [
    // Row 0 (Top Priority): Two-Tier Attention Center (#card-alerts)
    buildAttentionCenterCard(attData),
  ];

  const buildGatherNodes = () => {
    const nodes = [];
    // Row 1 (High Frequency): Universal Media URL One-Click Ingest Card (#card-media-ingest)
    nodes.push(
      buildMediaIngestCard({
        vm: vmData,
        ytdlpInfo,
        recentItems: recentMediaItems,
        isAdmin,
      })
    );

    // Row 2: 3 Collection Channel Cards + active ego-lite status strip
    const egoStatusNode = egoInfo
      ? egoInfo.state === 'running'
        ? el('span', { class: 'light lamp-green', text: 'ego-lite 运行中 · 自动复用登录态' })
        : egoInfo.state === 'not_running'
          ? el('span', { class: 'light lamp-orange', text: 'ego-lite 已安装未启动 · 请先打开' })
          : el('span', { class: 'flex-row' }, [
              el('span', { class: 'light lamp-orange', text: '未安装 ego-lite · 已启用备用通道' }),
              el('a', {
                class: 'btn btn-sm',
                href: egoInfo.download_url || getEgoLiteDownloadUrl(),
                target: '_blank',
                rel: 'noopener noreferrer',
                text: '下载 ego-lite 更方便 ↗',
              }),
            ])
      : el('span', { class: 'note', text: '扫码或解除暂停' });
    nodes.push(el('div', { class: 'sec' }, [el('h2', { text: '三平台收藏采集通道' }), egoStatusNode]));
    const syncGrid = el('div', { class: 'ops-grid-3 ops-sync-grid' });

    for (const meta of getSyncFamilies()) {
      const plat = meta.id;
      const card = el('article', { class: 'panel', id: `card-sync-${plat}` });
      if (!syncData) {
        card.classList.add('is-alert');
        card.appendChild(el('div', { class: 'ph' }, [el('div', { class: 'flex-row' }, [makeBrandLogo(plat, 'md'), el('h3', { text: meta.label })]), el('span', { class: 'light lamp-red', text: '读取失败' })]));
        card.appendChild(el('div', { class: 'muted mb-12', text: '通道状态暂时读不到，知识库可能正在重启。' }));
        card.appendChild(
          el('button', {
            class: 'btn btn-sm',
            type: 'button',
            text: '点此重试',
            onClick: (ev) =>
              withBusyButton(ev.currentTarget, '重试中…', async () => {
                try {
                  await renderRoute({ preserveScroll: true });
                  showToast('通道状态已刷新');
                } catch (err) {
                  showToast(formatActionErrorZh('重试读取', err));
                }
              }),
          })
        );
        syncGrid.appendChild(card);
        continue;
      }

      const p = syncData[plat];
      if (!p || !p.enabled) {
        card.appendChild(
          el('div', { class: 'ph' }, [
            el('div', { class: 'flex-row' }, [makeBrandLogo(plat, 'md'), el('h3', { text: meta.label })]),
            el('span', { class: 'light lamp-grey', text: '未启用' }),
          ])
        );
        card.appendChild(
          el('p', {
            class: 'muted',
            text: '灰度中未启用。启用需在知识库配置中加入该平台，且已上线平台连续 24 小时无风控。',
          })
        );
        syncGrid.appendChild(card);
        continue;
      }

      const brk = p.breaker || {};
      const isRisk = brk.state === 'open' && (brk.reason_code === 'SYNC_CAPTCHA' || brk.reason_code === 'SYNC_RISK_CODE');
      const isRed = !p.login_ok_at || isRisk || brk.reason_code === 'SYNC_LOGIN_LOST';
      const isOrange = !isRed && brk.state === 'open';
      const lampCls = isRed ? 'lamp-red' : isOrange ? 'lamp-orange' : 'lamp-green';
      const lampTxt = isRed ? '需要处理' : isOrange ? '已暂停' : '运行正常';
      if (isRed || isOrange) card.classList.add('is-alert');

      card.appendChild(
        el('div', { class: 'ph' }, [
          el('div', { class: 'flex-row' }, [makeBrandLogo(plat, 'md'), el('h3', { text: meta.label })]),
          el('span', { class: `light ${lampCls}`, text: lampTxt }),
        ])
      );

      const accDisplay =
        p.account_label === 'logged-in'
          ? '已登录'
          : p.account_label
            ? safeTruncate(p.account_label, 18)
            : '尚未登录';
      const kvItems = [
        el('dt', { text: '登录账号' }),
        el('dd', { text: accDisplay, title: p.account_label || '' }),
        el('dt', { text: '最近登录校验' }),
        el('dd', { text: fmtTime(p.login_ok_at) }),
        el('dt', { text: '今日已采 / 上限' }),
        el('dd', { text: `${p.today_count || 0} / ${p.daily_cap || 15}` }),
      ];
      if (lampCls !== 'lamp-green') {
        kvItems.push(
          el('dt', { text: '通道状态' }),
          el('dd', { text: labelOf(BREAKER_STATE_LABELS, brk.state, '正常') })
        );
      }
      card.appendChild(el('dl', { class: 'ops-kv' }, kvItems));

      if (isRisk) {
        card.appendChild(
          el('div', { class: 'fault-row fault-red mb-8' }, [
            el('span', { text: `平台安全验证中，${fmtHHMM(brk.open_until)} 后自动恢复` }),
          ])
        );
      } else if (brk.state === 'open' && brk.reason_code) {
        card.appendChild(
          el('div', { class: 'fault-row fault-orange mb-8' }, [
            el('span', { text: `暂停原因：${describeCodeZh(brk.reason_code)}` }),
          ])
        );
      }

      const runs = Array.isArray(p.last_runs) ? p.last_runs : [];
      const formatRunMeta = (r) => {
        const fCnt = Number(r.failed_items || 0);
        const dCnt = Number(r.deferred || 0);
        const sepParts = [];
        if (fCnt > 0) sepParts.push(`失败 ${fCnt} 条`);
        if (dCnt > 0) sepParts.push(`延后 ${dCnt} 条`);
        return sepParts.length ? ` · ${sepParts.join(' · ')}` : '';
      };
      if (runs.length) {
        const latest = runs[0];
        const latestTxt = `${fmtTime(latest.started_at)}${latest.dry_run ? '（试跑）' : ''}${latest.fallback_used ? '（备用通道）' : ''} · ${labelOf(SYNC_RUN_STATUS_LABELS, latest.status, '未知')}${formatRunMeta(latest)}${latest.error_code ? `（${describeCodeZh(latest.error_code)}）` : ''}`;
        card.appendChild(
          el('div', { class: 'ops-run-latest' }, [
            el('span', { class: 'muted', text: '最近执行' }),
            el('span', { text: latestTxt }),
          ])
        );
        if (runs.length > 1) {
          const histCount = Math.min(5, runs.length);
          card.appendChild(
            el('details', { class: 'ops-runs-fold' }, [
              el('summary', { text: `查看近 ${histCount} 次记录` }),
              el(
                'div',
                { class: 'ops-runs' },
                runs.slice(0, 5).map((r) =>
                  el('div', { class: 'ops-run-row' }, [
                    el('span', { text: `${fmtTime(r.started_at)}${r.dry_run ? '（试跑）' : ''}${r.fallback_used ? '（备用通道）' : ''}` }),
                    el('span', {
                      text: `${labelOf(SYNC_RUN_STATUS_LABELS, r.status, '未知')}${formatRunMeta(r)}${r.error_code ? ` · ${describeCodeZh(r.error_code)}` : ''}`,
                    }),
                  ])
                )
              ),
            ])
          );
        }
      }

      if (isAdmin) {
        const btns = [];
        if (!isRisk) {
          const needsLoginBtn = lampCls !== 'lamp-green' || Boolean(p.login_session);
          btns.push(
            el('button', {
              class: needsLoginBtn ? 'btn btn-sm btn-coral' : 'btn btn-sm',
              type: 'button',
              text: p.login_session ? `继续扫码（${labelOf(LOGIN_SESSION_STATE_LABELS, p.login_session.state)}）` : '复用登录',
              title: p.login_session ? '' : '复用 ego-lite 浏览器登录态',
              onClick: () => openQrFlowDialog(plat, p.login_session),
            })
          );
        }
        if (brk.reset_allowed_for_ops) {
          btns.push(
            el('button', {
              class: 'btn btn-sm',
              type: 'button',
              text: '解除暂停',
              onClick: async (ev) => {
                const btn = ev.currentTarget;
                const ok = await confirmDialog('解除同步暂停', `确认解除 ${meta.label} 的同步暂停吗？`, '解除暂停');
                if (!ok) return;
                await withBusyButton(btn, '解除中…', async () => {
                  try {
                    await apiFetch(`/api/ops/breaker/${encodeURIComponent(plat)}/reset`, { method: 'POST', body: {} });
                    showToast(`已解除 ${meta.label} 同步暂停`);
                    await refreshFaults({ force: true });
                    await renderRoute({ preserveScroll: true });
                  } catch (err) {
                    showToast(formatActionErrorZh('解除暂停', err));
                  }
                });
              },
            })
          );
        }
        if (!isRisk) {
          const now = Date.now();
          const cooldownMin = p.dry_run_available_at && p.dry_run_available_at > now ? Math.ceil((p.dry_run_available_at - now) / 60000) : 0;
          btns.push(
            el('button', {
              class: 'btn btn-sm',
              type: 'button',
              disabled: cooldownMin > 0,
              text: cooldownMin > 0 ? `${cooldownMin} 分钟后可再试` : '安全试跑',
              title: cooldownMin > 0 ? '' : '试跑一次（只看不入库）',
              onClick: (ev) =>
                withBusyButton(ev.currentTarget, '试跑中…', async () => {
                  try {
                    await apiFetch(`/api/ops/sync/${encodeURIComponent(plat)}/dry-run`, { method: 'POST', body: {} });
                    showToast(`${meta.label} 安全试跑已完成`);
                    await refreshFaults({ force: true });
                    await renderRoute({ preserveScroll: true });
                  } catch (err) {
                    showToast(formatActionErrorZh('安全试跑', err));
                  }
                }),
            })
          );
        }
        card.appendChild(el('div', { class: 'ops-sync-actions' }, btns));
      }

      syncGrid.appendChild(card);
    }
    nodes.push(syncGrid);

    // Row 3: M2.2 视频画面理解模式卡片（#card-video）
    nodes.push(buildVideoModeCard(vmData, isAdmin, { vmFetchedAt }));

    // Row 7: 6 Official Creator Studio External Links
    nodes.push(el('div', { class: 'sec' }, [el('h2', { text: '六大发布平台官方后台' }), el('span', { class: 'note', text: '工作台不代发，点此直达官方创作者后台' })]));
    const extStripEl = el(
      'div',
      { class: 'ext-strip' },
      getQuickOpenFamilies().map((meta) => {
        const k = meta.id;
        return el(
          'a',
          {
            class: 'ext-chip',
            href: meta.creatorUrl,
            target: '_blank',
            rel: 'noopener noreferrer',
            'data-ego-open': '1',
          },
          [
            makeBrandLogo(k, 'sm'),
            el('span', { class: 'ext-chip-name', text: meta.label }),
            el('span', { class: 'ext-chip-go', text: '前往 ↗' }),
          ]
        );
      })
    );
    bindHorizontalScrollFade(extStripEl);
    nodes.push(extStripEl);
    return nodes;
  };

  const buildEngineNodes = () => {
    const nodes = [];
    // Row 4: 3-Column Full-Width System Cards (知识库引擎 / 离线补发队列 / 台账与题池同步)
    const sysGrid3 = el('div', { class: 'ops-grid-3 ops-engine-grid' });

    // 4.1 知识库引擎卡
    const kbCard = el('article', { class: isAdmin ? 'panel has-foot' : 'panel', id: 'card-kb' });
    if (!sys) {
      kbCard.appendChild(
        el('div', { class: 'ph' }, [
          el('div', { class: 'flex-row' }, [
            makeIconTile('shield', 'coral', 'sm'),
            el('h3', { text: '知识库引擎' }),
          ]),
          el('span', { class: 'light lamp-red', text: '读取失败' }),
        ])
      );
      kbCard.appendChild(
        el('button', {
          class: 'btn btn-sm',
          type: 'button',
          text: '点此重试',
          onClick: (ev) =>
            withBusyButton(ev.currentTarget, '重试中…', async () => {
              try {
                await renderRoute({ preserveScroll: true });
                showToast('系统状态已刷新');
              } catch (err) {
                showToast(formatActionErrorZh('重试读取', err));
              }
            }),
        })
      );
    } else {
      const kbState = sys.kb?.state || 'offline';
      const isOnline = kbState === 'ok' || kbState === 'degraded';
      const isUnconfigured = kbState === 'unconfigured';
      const isDegraded = kbState === 'degraded';
      kbCard.appendChild(
        el('div', { class: 'ph' }, [
          el('div', { class: 'flex-row' }, [
            makeIconTile('shield', isOnline ? 'mint' : isUnconfigured ? 'sky' : 'coral', 'sm'),
            el('h3', { text: '知识库引擎' }),
          ]),
          el('span', {
            class: `light ${isOnline ? (isDegraded ? 'lamp-orange' : 'lamp-green') : isUnconfigured ? 'lamp-muted' : 'lamp-red'}`,
            text: labelOf(KB_STATE_LABELS, kbState, '离线'),
          }),
        ])
      );
      if (isOnline) {
        kbCard.appendChild(
          el('dl', { class: 'ops-kv' }, [
            el('dt', { text: '版本与存储' }),
            el('dd', { text: `${sys.kb.version || '未知'} · 网盘${sys.kb.nas ? '正常' : '异常'}` }),
            el('dt', { text: '入库队列' }),
            el('dd', { text: `排队 ${sys.kb.queue?.QUEUED ?? 0} 条 · 失败 ${sys.kb.queue?.DEAD_LETTER ?? 0} 条` }),
            el('dt', { text: '需人工处理提醒' }),
            el('dd', { text: `${Number(state.attention?.human_count || 0)} 条` }),
            el('dt', { text: '最近检查' }),
            el('dd', { text: fmtTime(sys.kb.checked_at) }),
          ])
        );
      } else if (isUnconfigured) {
        kbCard.appendChild(
          el('p', {
            class: 'muted',
            text: sys.kb?.message_zh || '当前未连接外部知识库服务，灵感池与复盘将以本地模式运行。',
          })
        );
      } else {
        // 三态：AI 正在自动恢复 / 自动恢复失败需人工 / 离线等待下一轮探测
        const rec = state.opsAutomation?.kb_recovery || null;
        const recStatus = rec?.status || '';
        let statusText = '知识库服务没有响应。离线期间转选题和复盘会进补发队列，AI 正按分钟自动探测并恢复。';
        let lamp = 'lamp-orange';
        let lampText = '自动恢复中';
        if (recStatus === 'recovering') {
          const n = Number(rec?.attempts || 1);
          statusText = `已自动重启知识库引擎，正在等它起来（第 ${n} 次尝试）。离线期间的转选题与复盘仍留在补发队列。`;
          lampText = `AI 正在自动恢复…（第 ${n} 次）`;
        } else if (recStatus === 'failed') {
          statusText = `自动恢复失败：${rec?.last_error || '重启后仍未恢复'}。补发队列不受影响，需要人工排查。`;
          lamp = 'lamp-red';
          lampText = '自动恢复失败，需人工';
        } else if (rec?.recovered_at) {
          statusText = `已自动恢复（${fmtTime(rec.recovered_at)}），离线期间的补发会自动补写。`;
          lamp = 'lamp-green';
          lampText = '已自动恢复';
        }
        kbCard.appendChild(el('span', { class: `light ${lamp}`, text: lampText }));
        kbCard.appendChild(el('p', { class: 'muted', text: statusText }));
        const restartCmd = String(state.publicConfig?.supervisor?.restartCmd || '').trim();
        if (restartCmd) {
          kbCard.appendChild(
            el('details', { class: 'kb-recover-more' }, [
              el('summary', { class: 'kb-recover-summary', text: '更多' }),
              el('code', { class: 'cmd-code', text: restartCmd }),
            ])
          );
        }
      }
    }
    // 底部操作：与另两张卡（立即重试全部 / 刷新台账与题池）同为「对本卡数据做一次操作」，
    // 这里给的是只针对引擎健康状态的一次复检，不影响其他卡的数据。
    if (isAdmin) {
      kbCard.appendChild(
        el('div', { class: 'ops-card-foot' }, [
          el('button', {
            class: 'btn btn-sm',
            type: 'button',
            text: '重新检测',
            onClick: (ev) =>
              withBusyButton(ev.currentTarget, '检测中…', async () => {
                try {
                  await apiFetch('/api/system/health?force=1');
                  await refreshFaults({ force: true });
                  await renderRoute({ preserveScroll: true });
                  showToast('引擎状态已重新检测');
                } catch (err) {
                  showToast(formatActionErrorZh('检测引擎', err));
                }
              }),
          }),
        ])
      );
    }
    sysGrid3.appendChild(kbCard);

    // 4.2 离线补发队列卡
    const outboxCard = el('article', { class: isAdmin ? 'panel has-foot' : 'panel', id: 'card-outbox' });
    const ob = sys?.outbox || { pending: 0, done: 0, failed: 0 };
    const hasOutboxBacklog = Number(ob.pending || 0) + Number(ob.failed || 0) > 0;
    outboxCard.appendChild(
      el('div', { class: 'ph' }, [
        el('div', { class: 'flex-row' }, [
          makeIconTile('bolt', hasOutboxBacklog ? 'amber' : 'sky', 'sm'),
          el('h3', { text: '离线补发队列' }),
        ]),
      ])
    );
    outboxCard.appendChild(
      el('dl', { class: 'ops-kv' }, [
        el('dt', { text: '待补发' }),
        el('dd', { text: `${ob.pending} 条` }),
        el('dt', { text: '已失败' }),
        el('dd', { text: `${ob.failed} 条` }),
        el('dt', { text: '已同步' }),
        el('dd', { text: `${ob.done} 条` }),
      ])
    );
    if (isAdmin) {
      outboxCard.appendChild(
        el('div', { class: 'ops-card-foot' }, [
          el('button', {
            class: hasOutboxBacklog ? 'btn btn-sm btn-coral' : 'btn btn-sm',
            type: 'button',
            text: '立即重试全部',
            onClick: (ev) =>
              withBusyButton(ev.currentTarget, '重试中…', async () => {
                try {
                  const { data: r } = await apiFetch('/api/ops/outbox/retry-all', { method: 'POST', body: {} });
                  showToast(`补发完成：成功 ${r.succeeded}，待处理 ${r.failed}`);
                  await refreshFaults({ force: true });
                  await renderRoute({ preserveScroll: true });
                } catch (err) {
                  showToast(formatActionErrorZh('批量补发', err));
                }
              }),
          }),
        ])
      );
    }
    sysGrid3.appendChild(outboxCard);

    // 4.3 台账与题池同步卡
    const importCard = el('article', { class: isAdmin ? 'panel has-foot' : 'panel', id: 'card-import' });
    const latestImp = importRuns[0] || null;
    importCard.appendChild(
      el('div', { class: 'ph' }, [
        el('div', { class: 'flex-row' }, [
          makeIconTile('calendar', 'mint', 'sm'),
          el('h3', { text: '台账与题池同步' }),
        ]),
      ])
    );
    const autoSync = sys?.auto_sync || null;
    const impRows = [];
    impRows.push(
      el('dt', { text: '后台自动同步' }),
      el('dd', { text: `已开启（每 ${autoSync?.interval_min || 5} 分钟静默检测变更）` })
    );
    if (autoSync?.last_checked_at) {
      impRows.push(el('dt', { text: '最近自动检测' }), el('dd', { text: fmtTime(autoSync.last_checked_at) }));
    }
    if (autoSync?.last_synced_at) {
      impRows.push(el('dt', { text: '最近自动同步' }), el('dd', { text: fmtTime(autoSync.last_synced_at) }));
    }
    if (latestImp) {
      impRows.push(
        el('dt', { text: '最近导入时间' }),
        el('dd', { text: fmtTime(latestImp.finished_at || latestImp.started_at) }),
        el('dt', { text: '最近结果' }),
        el('dd', { text: `新建 ${latestImp.created} · 更新 ${latestImp.updated} · 跳过 ${latestImp.skipped}` })
      );
    }
    importCard.appendChild(
      impRows.length
        ? el('dl', { class: 'ops-kv' }, impRows)
        : el('div', { class: 'muted', text: '尚无导入记录，点右上角立即同步一次。' })
    );
    if (isAdmin) {
      importCard.appendChild(
        el('div', { class: 'ops-card-foot' }, [
          el('button', {
            class: 'btn btn-sm btn-coral-outline',
            type: 'button',
            text: '刷新台账与题池',
            onClick: (ev) =>
              withBusyButton(ev.currentTarget, '同步中…', async () => {
                try {
                  const { data: r } = await apiFetch('/api/ops/import', {
                    method: 'POST',
                    body: { targets: ['ledger', 'questions', 'chapters'] },
                  });
                  const c = (r.reports || []).reduce((s, x) => s + Number(x.created || 0), 0);
                  const u = (r.reports || []).reduce((s, x) => s + Number(x.updated || 0), 0);
                  const ru = (r.reports || []).reduce((s, x) => s + Number(x.reconcile?.updated || 0), 0);
                  const rv = (r.reports || []).reduce((s, x) => s + Number(x.reconcile?.voided || 0), 0);
                  const recMsg = ru || rv ? `，对账转已发 ${ru}、作废 ${rv}` : '';
                  showToast(`同步完成：新建 ${c}，更新 ${u}${recMsg}`);
                  state.opsAutomation = null;
                  await refreshFaults({ force: true });
                  await renderRoute({ preserveScroll: true });
                } catch (err) {
                  showToast(formatActionErrorZh('同步台账', err));
                }
              }),
          }),
        ])
      );
    }
    sysGrid3.appendChild(importCard);
    nodes.push(sysGrid3);

    // Row 4.5: 只读「自动化调度」独立卡（与知识库引擎卡同级，支持 30 秒轮询原地刷新）
    const autoCard = buildAutomationCard(state.opsAutomation);
    if (autoCard) nodes.push(autoCard);

    // Row 4.6: 通用「定时任务心跳看门狗」卡（展示超时/从未上报/异常黄牌）
    const hbCard = buildHeartbeatsCard(sys?.heartbeats || attData?.heartbeats || null);
    if (hbCard) nodes.push(hbCard);

    // Row 5: 入库失败任务卡（统一使用 renderPager）
    const jobsCard = el('article', {
      class: jItems && jItems.length === 0 ? 'panel ops-compact-empty ops-jobs-card is-empty' : 'panel ops-jobs-card',
      id: 'card-jobs',
    });
    if (jItems === null) {
      jobsCard.appendChild(
        el('div', { class: 'ph' }, [
          el('div', { class: 'flex-row' }, [
            makeIconTile('wrench', 'coral', 'sm'),
            el('h3', { text: '入库失败任务' }),
          ]),
          el('span', { class: 'light lamp-red', text: '读取失败' }),
        ])
      );
      jobsCard.appendChild(
        el('button', {
          class: 'btn btn-sm',
          type: 'button',
          text: '点此重试',
          onClick: (ev) =>
            withBusyButton(ev.currentTarget, '重试中…', async () => {
              try {
                await renderRoute({ preserveScroll: true });
                showToast('任务列表已刷新');
              } catch (err) {
                showToast(formatActionErrorZh('重试读取', err));
              }
            }),
        })
      );
    } else {
      jobsCard.appendChild(
        el('div', { class: 'ph' }, [
          el('div', { class: 'flex-row' }, [
            makeIconTile(jItems.length > 0 ? 'wrench' : 'check', jItems.length > 0 ? 'coral' : 'mint', 'sm'),
            el('div', { class: 'ops-jobs-heading' }, [
              el('h3', { text: `入库失败任务（${jItems.length} 条）` }),
              el('div', {
                class: 'muted ops-jobs-sub',
                text: jItems.length > 0 ? '按任务状态决定能否重试。受理后仍须核对入库结果' : '当前无失败任务',
              }),
            ]),
          ]),
          isAdmin && jItems.some(j => j.can_replay === true && j.state === 'DEAD_LETTER')
            ? el('button', {
                class: 'btn btn-sm btn-coral',
                type: 'button',
                text: '重试可处理项',
                onClick: (ev) =>
                  withBusyButton(ev.currentTarget, '重试中…', async () => {
                    try {
                      const { data: r } = await apiFetch('/api/ops/jobs/replay-all', { method: 'POST', body: {} });
                      showToast(`本批已受理 ${r.accepted} 条，跳过 ${r.skipped} 条，拒绝 ${r.rejected} 条，待核 ${r.unconfirmed} 条`);
                      state.pagers.opsJobs.page = 1;
                      await refreshFaults({ force: true });
                      await renderRoute({ preserveScroll: true });
                    } catch (err) {
                      showToast(formatActionErrorZh('重试可处理项', err));
                    }
                  }),
              })
            : null,
        ])
      );
      const jobsListHost = el('div', { class: 'stack' });
      const jobsPagerHost = el('div', { class: 'ops-pager-slot' });
      const renderJobsPage = () => {
        jobsListHost.replaceChildren();
        jobsPagerHost.replaceChildren();
        if (!jItems.length) return;
        const pg = state.pagers.opsJobs;
        const totalJobPages = Math.max(1, Math.ceil(jItems.length / pg.pageSize));
        if (pg.page > totalJobPages) pg.page = totalJobPages;
        if (pg.page < 1) pg.page = 1;
        const jSlice = jItems.slice((pg.page - 1) * pg.pageSize, pg.page * pg.pageSize);
        for (const j of jSlice) {
          jobsListHost.appendChild(
            el('div', { class: 'row-item' }, [
              el('div', { class: 'ops-row-body' }, [
                el('strong', { text: safeTruncate(j.title || labelOf(SOURCE_LABELS, j.source_platform, '入库任务'), 36) }),
                el('div', { class: 'muted', text: `${fmtTime(j.updated_at)} · ${describeCodeZh(j.last_error_code || 'DEAD_LETTER')}` }),
              ]),
              isAdmin && j.can_replay !== false
                ? el('button', {
                    class: 'btn btn-sm',
                    type: 'button',
                    text: '重试',
                    onClick: (ev) =>
                      withBusyButton(ev.currentTarget, '重试…', async () => {
                        try {
                          const { data: receipt } = await apiFetch(`/api/ops/jobs/${encodeURIComponent(j.job_id)}/replay`, { method: 'POST', body: {} });
                          showToast(receipt?.accepted === true && receipt.job_id === j.job_id ? '重试已受理，待核对入库结果' : '受理情况待核，请先刷新');
                          await refreshFaults({ force: true });
                          await renderRoute({ preserveScroll: true });
                        } catch (err) {
                          showToast(formatActionErrorZh('重试入库', err));
                        }
                      }),
                  })
                : null,
            ])
          );
        }
        const pagerNode = renderPager({
          total: jItems.length,
          page: pg.page,
          pageSize: pg.pageSize,
          pageSizeOptions: [10, 20, 50],
          id: 'pager-jobs',
          scrollTarget: jobsCard,
          onChange: ({ page, pageSize, scrollTarget }) => {
            state.pagers.opsJobs.page = page;
            state.pagers.opsJobs.pageSize = pageSize;
            renderJobsPage();
            scrollAnchorIntoView(scrollTarget);
          },
        });
        if (pagerNode) jobsPagerHost.appendChild(pagerNode);
      };
      renderJobsPage();
      jobsCard.appendChild(jobsListHost);
      jobsCard.appendChild(jobsPagerHost);
    }
    nodes.push(jobsCard);

    // Row 6 (Low Frequency, Collapsed by Default): Compliance Auto-Check Schedule (#card-red-schedule)
    const rDraft = state.redSchedDraft;
    const isDirty =
      rDraft.enabled !== Boolean(savedSched.enabled) ||
      JSON.stringify([...rDraft.times].sort()) !== JSON.stringify([...(savedSched.times || [])].sort());

    const saveRedSchedule = async (nextEnabled = rDraft.enabled, nextTimes = rDraft.times) => {
      try {
        const { data: res } = await apiFetch('/api/ops/red-check-schedule', {
          method: 'POST',
          body: { enabled: Boolean(nextEnabled), times: nextTimes },
        });
        state.redSchedDraft = { enabled: Boolean(res.enabled), times: [...res.times] };
        showToast(res.enabled ? `合规巡检时间已保存：每日 ${res.times.join(' / ')}` : '已暂停合规自动巡检');
        await renderRoute({ preserveScroll: true });
      } catch (err) {
        showToast(formatActionErrorZh('保存排期', err));
      }
    };

    const schedSummaryText = rDraft.enabled
      ? `每日 ${(rDraft.times || []).join(' / ')} · 运行中`
      : '已暂停';
    const schedDetails = el('details', { class: 'record-live-collapse rcs-collapse', id: 'card-red-schedule' }, [
      el('summary', { class: 'record-live-summary' }, [
        el('div', { class: 'flex-row' }, [
          makeIconTile('calendar', rDraft.enabled ? 'sky' : 'slate', 'sm'),
          el('strong', { text: '合规自动巡检时间' }),
          el('span', { class: `chip ${rDraft.enabled ? 'chip-green' : 'chip-muted'}`, text: schedSummaryText }),
        ]),
        el('span', { class: 'record-live-caret', text: '展开设置' }),
      ]),
      el('div', { class: 'record-live-body mt-12' }, [
        el('div', { class: 'flex-row mb-12' }, [
          el('span', {
            class: 'muted',
            text: savedSched.last_run_at
              ? `上次运行 ${fmtTime(savedSched.last_run_at)}`
              : '到点自动复检待发作品合规红线，结果写入下方运维记录',
          }),
          isAdmin
            ? el('button', {
                class: 'btn btn-sm',
                type: 'button',
                text: rDraft.enabled ? '暂停巡检' : '开启巡检',
                onClick: (ev) =>
                  withBusyButton(ev.currentTarget, '保存中…', () => saveRedSchedule(!rDraft.enabled, rDraft.times)),
              })
            : null,
          isAdmin
            ? el('button', {
                class: 'btn btn-sm btn-coral-outline',
                type: 'button',
                id: 'btn-rcs-save',
                disabled: !isDirty,
                text: '保存巡检时间',
                onClick: (ev) =>
                  withBusyButton(ev.currentTarget, '保存中…', () => saveRedSchedule(rDraft.enabled, rDraft.times)),
              })
            : null,
        ]),
        el('div', { class: 'rcs-times-row' }, [
          el('span', { class: 'rcs-times-label', text: '每日巡检时段（1–4 个）：' }),
          ...rDraft.times.map((t, idx) =>
            el('div', { class: 'rcs-time-chip' }, [
              el('input', {
                type: 'time',
                class: 'rcs-time-inp',
                value: t,
                disabled: !isAdmin,
                'aria-label': `巡检时段 ${idx + 1}`,
                onChange: (ev) => {
                  const v = String(ev.target.value || '').trim();
                  if (!v) return;
                  rDraft.times[idx] = v;
                  renderRoute({ preserveScroll: true });
                },
              }),
              isAdmin && rDraft.times.length > 1
                ? el('button', {
                    class: 'rcs-time-del',
                    type: 'button',
                    title: '删除该时段',
                    'aria-label': '删除该时段',
                    text: '×',
                    onClick: () => {
                      rDraft.times.splice(idx, 1);
                      renderRoute({ preserveScroll: true });
                    },
                  })
                : null,
            ])
          ),
          isAdmin && rDraft.times.length < 4
            ? el('button', {
                class: 'btn btn-sm btn-ghost',
                type: 'button',
                text: '+ 添加时段',
                onClick: () => {
                  const defaults = ['12:00', '15:00', '20:00', '21:00'];
                  const next = defaults.find((x) => !rDraft.times.includes(x)) || '20:00';
                  rDraft.times.push(next);
                  renderRoute({ preserveScroll: true });
                },
              })
            : null,
        ]),
        savedSched.default_synced
          ? el('div', {
              class: 'rcs-sync-bar is-synced',
              text: '已与群内 AI 每日 09:00 / 18:00 自动改稿重检同步对齐；工作台也会准时复检并记入运维记录。',
            })
          : el('div', { class: 'rcs-sync-bar is-custom' }, [
              el('span', {
                text: savedSched.enabled
                  ? `工作台本地复检已按每日 ${(savedSched.times || []).join(' / ')} 生效；群内 AI 自动改稿定时需发给主助理同步。`
                  : '工作台本地复检已暂停；如需同步暂停群内 AI 自动改稿定时，请发给主助理确认。',
              }),
              el('button', {
                class: 'btn btn-sm btn-soft',
                type: 'button',
                text: '复制同步指令给主助理',
                onClick: () => {
                  const cmd = savedSched.enabled
                    ? `帮我把群里的红灯自动改稿定时同步改为 ${(savedSched.times || []).join(' / ')}`
                    : '帮我暂停群里的红灯自动改稿定时任务';
                  navigator.clipboard?.writeText(cmd).then(
                    () => showToast('已复制同步指令，直接发群里即可'),
                    () => showToast('复制失败，请检查剪贴板权限')
                  );
                },
              }),
            ]),
      ]),
    ]);
    if (isDirty) schedDetails.open = true;
    nodes.push(schedDetails);

    // Row 8: Collapsible persistent ops action log (uses unified renderPager, 10/page)
    const actionsCard = el('details', { class: 'record-live-collapse', id: 'card-actions' }, [
      el('summary', { class: 'record-live-summary' }, [
        el('div', { class: 'flex-row' }, [
          makeIconTile('history', 'slate', 'sm'),
          el('strong', { text: '最近 100 条运维操作记录' }),
          el('span', { class: 'muted', text: '永久保存在本地数据库，记录每次切模式、修复、重检、扫码与导入结果' }),
        ]),
        el('span', { class: 'record-live-caret', text: '展开查看' }),
      ]),
    ]);
    const actionsBody = el('div', { class: 'record-live-body' });
    if (!actionItems.length) {
      actionsBody.appendChild(
        el('div', { class: 'mt-12' }, makeEmpty('暂无运维操作记录', '在工作台点击切模式、修复、检测、刷新或扫码后会持久记录在这里（最多保留 100 条）。'))
      );
    } else {
      const actListHost = el('div', { class: 'stack mt-12' });
      const actPagerHost = el('div', { class: 'ops-pager-slot' });
      const renderActionsPage = () => {
        actListHost.replaceChildren();
        actPagerHost.replaceChildren();
        const pg = state.pagers.opsActions;
        const totalPages = Math.max(1, Math.ceil(actionItems.length / pg.pageSize));
        if (pg.page > totalPages) pg.page = totalPages;
        if (pg.page < 1) pg.page = 1;
        const slice = actionItems.slice((pg.page - 1) * pg.pageSize, pg.page * pg.pageSize);
        for (const a of slice) {
          actListHost.appendChild(
            el('div', { class: 'row-item' }, [
              el('div', null, [
                el('strong', {
                  text: formatOpsActionTitle(a),
                }),
                el('div', { class: 'muted', text: `${fmtTime(a.started_at)} · ${a.message_zh || ''}` }),
              ]),
              el('span', {
                class: `chip ${a.ok === true ? 'chip-green' : a.ok === false ? 'chip-red' : 'chip-info'}`,
                text: a.ok === true ? '成功' : a.ok === false ? '失败' : '进行中',
              }),
            ])
          );
        }
        const pagerNode = renderPager({
          total: actionItems.length,
          page: pg.page,
          pageSize: pg.pageSize,
          pageSizeOptions: [10, 20, 50],
          id: 'pager-ops-actions',
          scrollTarget: actionsCard,
          onChange: ({ page, pageSize, scrollTarget }) => {
            state.pagers.opsActions.page = page;
            state.pagers.opsActions.pageSize = pageSize;
            renderActionsPage();
            scrollAnchorIntoView(scrollTarget);
          },
        });
        if (pagerNode) actPagerHost.appendChild(pagerNode);
      };
      renderActionsPage();
      actionsBody.appendChild(actListHost);
      actionsBody.appendChild(actPagerHost);
    }
    actionsCard.appendChild(actionsBody);
    nodes.push(actionsCard);

    return nodes;
  };

  // 分段控件（待办 / 采集 / 引擎）+ 按需缓存当前段 DOM
  let activeSeg =
    (anchor && (OPS_ANCHOR_TO_SEG[anchor] || (anchor.startsWith('card-sync-') ? 'gather' : null))) ||
    readStoredOpsSeg();
  const segNodeCache = new Map();
  const getSegNodes = (segId) => {
    if (!segNodeCache.has(segId)) {
      if (segId === 'gather') segNodeCache.set(segId, buildGatherNodes());
      else if (segId === 'engine') segNodeCache.set(segId, buildEngineNodes());
      else segNodeCache.set('todo', buildTodoNodes());
    }
    return segNodeCache.get(segId);
  };

  const segButtons = OPS_SEGS.map((seg) =>
    el(
      'button',
      {
        type: 'button',
        role: 'tab',
        class: seg.id === activeSeg ? 'on' : '',
        'data-ops-seg': seg.id,
        'aria-selected': seg.id === activeSeg ? 'true' : 'false',
        'aria-controls': 'ops-seg-panel',
      },
      [
        el('span', { text: seg.label }),
        seg.id === 'todo' && humanCount > 0
          ? el('span', { class: 'ops-seg-badge', text: String(humanCount) })
          : null,
      ]
    )
  );

  const segControl = el(
    'div',
    { class: 'seg filter-seg ops-seg', role: 'tablist', 'aria-label': '运维页分段切换' },
    segButtons
  );
  const segBar = el('div', { class: 'ops-seg-bar', id: 'ops-seg-bar' }, [segControl]);
  const segHost = el('div', {
    class: 'ops-seg-panel',
    id: 'ops-seg-panel',
    role: 'tabpanel',
    'data-ops-seg': activeSeg,
  });

  const applyOpsSeg = (segId, { persist = true, scrollTop = false } = {}) => {
    if (!OPS_SEGS.some((s) => s.id === segId)) return;
    if (activeSeg === 'gather' && segId !== 'gather') {
      flushVideoKeywordsSave();
    }
    activeSeg = segId;
    if (persist) writeStoredOpsSeg(segId);
    for (const btn of segButtons) {
      const isOn = btn.getAttribute('data-ops-seg') === segId;
      btn.classList.toggle('on', isOn);
      btn.setAttribute('aria-selected', isOn ? 'true' : 'false');
    }
    segHost.setAttribute('data-ops-seg', segId);
    segHost.replaceChildren(...getSegNodes(segId));
    if (segId === 'engine' && state.opsAutomation) {
      patchAutoPanel(state.opsAutomation);
    }
    if (scrollTop) {
      const pane = segHost.closest('.pager-pane');
      if (pane) {
        const barTop = Math.max(0, segBar.offsetTop - 2);
        if (pane.scrollTop > barTop) pane.scrollTop = barTop;
      } else {
        const rect = segBar.getBoundingClientRect();
        if (rect.top < 12) {
          window.scrollTo({ top: Math.max(0, window.scrollY + rect.top - 12), behavior: 'auto' });
        }
      }
    }
  };

  const onSegClick = (ev) => {
    const btn = ev.target instanceof Element ? ev.target.closest('button[data-ops-seg]') : null;
    if (!btn) return;
    const nextSeg = btn.getAttribute('data-ops-seg');
    if (!nextSeg || nextSeg === activeSeg) return;
    applyOpsSeg(nextSeg, { persist: true, scrollTop: true });
  };

  const onSegKeydown = (ev) => {
    if (ev.key !== 'ArrowLeft' && ev.key !== 'ArrowRight') return;
    const idx = OPS_SEGS.findIndex((s) => s.id === activeSeg);
    if (idx < 0) return;
    ev.preventDefault();
    const nextIdx = (idx + (ev.key === 'ArrowRight' ? 1 : -1) + OPS_SEGS.length) % OPS_SEGS.length;
    const nextSeg = OPS_SEGS[nextIdx].id;
    applyOpsSeg(nextSeg, { persist: true, scrollTop: true });
    segButtons[nextIdx]?.focus();
  };

  let segBound = false;
  const nextSegBinding = {
    attach() {
      if (segBound) return;
      segControl.addEventListener('click', onSegClick);
      segControl.addEventListener('keydown', onSegKeydown);
      segBound = true;
    },
    detach() {
      if (!segBound) return;
      segControl.removeEventListener('click', onSegClick);
      segControl.removeEventListener('keydown', onSegKeydown);
      segBound = false;
    },
  };

  root.appendChild(segBar);
  root.appendChild(segHost);

  // 所有全局副作用（写 state、清轮询、解绑旧监听/绑定新监听、启动巡检、锚点滚动）
  // 统一收进 commit()，仅在调用方序列号校验通过且挂载 DOM 后才执行，杜绝过期渲染踩掉新监听。
  return () => {
    if (isStale()) return false;
    if (fetchedAutomation !== undefined) {
      state.opsAutomation = fetchedAutomation;
    }
    if (attRes.status === 'fulfilled' && attRes.value?.data) {
      state.attention = attRes.value.data;
      renderFaultBanner();
    }
    if (egoInfo) state.egoLite = egoInfo;
    if (!state.redSchedDraft) {
      state.redSchedDraft = {
        enabled: Boolean(savedSched.enabled),
        times: [...(savedSched.times || ['09:00', '18:00'])],
      };
    }
    if (anchor === 'vm-keywords-editor' || anchor === 'vm-daily-cap-bar' || anchor === 'vm-private-policy') {
      if (!state.gatherFolds) state.gatherFolds = { vmRules: false, vmSpot: false };
      state.gatherFolds.vmRules = true;
    } else if (anchor === 'vm-spot-watch') {
      if (!state.gatherFolds) state.gatherFolds = { vmRules: false, vmSpot: false };
      state.gatherFolds.vmSpot = true;
    }
    if (state.videoPollTimer) {
      clearTimeout(state.videoPollTimer);
      state.videoPollTimer = null;
    }
    if (state.mediaPollTimer) {
      clearTimeout(state.mediaPollTimer);
      state.mediaPollTimer = null;
    }
    stopOpsSegListeners();
    opsSegBinding = nextSegBinding;
    applyOpsSeg(activeSeg, { persist: false, scrollTop: false });
    if (state.activeRoute === 'ops') {
      opsSegBinding.attach();
      startAutoWatch();
    }
    if (anchor) {
      requestAnimationFrame(() => {
        if (isStale()) return;
        const target = document.getElementById(anchor);
        if (!target) return;
        const hTrack = target.closest('.ops-sync-grid');
        if (hTrack && hTrack.scrollWidth > hTrack.clientWidth) {
          hTrack.scrollLeft = Math.max(0, target.offsetLeft - Math.round((hTrack.clientWidth - target.offsetWidth) / 2));
        }
        target.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' });
      });
    }
    return true;
  };
}
