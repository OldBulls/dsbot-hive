/**
 * 运维 · 视频画面理解引擎与全网音视频一键入库卡片（views/ops/engine.js）
 */
import { el, labelOf } from '../../components/dom.js';
import { INGEST_JOB_STATE_LABELS, MEDIA_TIER_LABELS, PLATFORM_LABELS, VIDEO_BACKEND_KIND_LABELS, VIDEO_CHECK_LABELS, VIDEO_EFFORT_LABELS, VIDEO_EGRESS_LABELS, VIDEO_INPUT_LABELS, VIDEO_MODE_LABELS, VIDEO_PRIVATE_POLICY_LABELS, VIDEO_REPAIR_ACTION_LABELS, VIDEO_STATUS_LABELS, describeCodeZh } from '../../components/i18n.js';
import { showToast } from '../../components/toast.js';
import { closeDialogWithAnimation, attachSheetDragToDismiss, openModalDialog } from '../../components/dialog.js';
import { helpButton } from '../../components/help.js';
import { safeTruncate, fmtTime, fmtHHMM, formatActionErrorZh } from '../../components/format.js';
import { makeSvgIcon, makeIconTile } from '../../components/viz.js';
import { getSyncFamilies } from '../../components/platforms.js';
import { state, withBusyButton, confirmDialog, apiFetch, navigateTarget, refreshFaults, renderRoute } from '../../components/api.js';

const VIDEO_KEYWORDS_DEBOUNCE_MS = 1200;
let videoKeywordsTimer = null;

function sameStringArray(a, b) {
  if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

export function cancelVideoKeywordsTimer() {
  if (videoKeywordsTimer) {
    window.clearTimeout(videoKeywordsTimer);
    videoKeywordsTimer = null;
  }
}

export function resetVideoKeywordsState() {
  cancelVideoKeywordsTimer();
  state.videoDraftKeywords = null;
  state.videoKeywordsBase = null;
  state.videoKeywordsDirty = false;
  state.videoKeywordsSaving = false;
}

export async function flushVideoKeywordsSave({ keepalive = false, silent = false } = {}) {
  cancelVideoKeywordsTimer();
  if (!state.videoKeywordsDirty || state.role !== 'admin' || !Array.isArray(state.videoDraftKeywords)) {
    return;
  }
  if (state.videoKeywordsSaving) {
    return;
  }
  const payloadKeywords = [...state.videoDraftKeywords];
  const sentRev = state.videoKeywordsRev;
  state.videoKeywordsDirty = false;
  state.videoKeywordsSaving = true;
  if (!silent && !keepalive) {
    showToast('正在保存关键词…');
  }
  try {
    const { data } = await apiFetch('/api/ops/video-keywords', {
      method: 'POST',
      body: { keywords: payloadKeywords },
      keepalive,
    });
    state.videoKeywordsSaving = false;
    const persisted = Array.isArray(data?.deep_keywords) ? [...data.deep_keywords] : payloadKeywords;
    state.videoKeywordsBase = [...persisted];
    state.videoKeywordsSavedAt = Date.now();
    if (state.faults && state.faults.video_mode) {
      state.faults.video_mode.deep_keywords = [...persisted];
    }
    if (state.videoKeywordsRev === sentRev) {
      state.videoDraftKeywords = [...persisted];
      if (!silent && !keepalive) {
        showToast(data?.message_zh || '关键词已保存');
      }
    } else {
      state.videoKeywordsDirty = true;
      flushVideoKeywordsSave({ keepalive, silent });
    }
  } catch (err) {
    state.videoKeywordsSaving = false;
    if (state.videoKeywordsRev !== sentRev) {
      state.videoKeywordsDirty = true;
      flushVideoKeywordsSave({ keepalive, silent });
    } else if (!silent && !keepalive) {
      showToast(err?.message || '关键词保存失败，已保留本地修改');
    }
  }
}

function scheduleVideoKeywordsSave() {
  state.videoKeywordsRev += 1;
  state.videoKeywordsDirty = true;
  cancelVideoKeywordsTimer();
  videoKeywordsTimer = window.setTimeout(() => {
    videoKeywordsTimer = null;
    flushVideoKeywordsSave();
  }, VIDEO_KEYWORDS_DEBOUNCE_MS);
}

export function buildVideoModeCard(vm, isAdmin, { vmFetchedAt = 0 } = {}) {
  const card = el('article', { class: 'panel vm-panel', id: 'card-video' });
  if (!vm) {
    card.appendChild(
      el('div', { class: 'ph' }, [
        el('div', { class: 'flex-row' }, [
          makeIconTile('video', 'coral', 'sm'),
          el('h3', { text: '视频画面理解模式' }),
        ]),
        el('span', { class: 'light lamp-red', text: '读取失败' }),
      ])
    );
    card.appendChild(el('p', { class: 'muted mb-12', text: '暂时无法读取知识库视频理解状态，请稍后重试。' }));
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

  if (vm.available === false || vm.mode === 'none') {
    card.appendChild(el('p', {class:'muted',text:'尚未启用视频理解引擎。先核对服务与授权，当前可手动管理笔记。'}));
    return card;
  }
  const extendedRepair = vm.extended_repair === true;
  const backends = Array.isArray(vm.backends) ? vm.backends : [];
  const modeChecks = Array.isArray(vm.mode_checks) ? vm.mode_checks : [];
  const repair = vm.repair || { state: 'idle', action: null, tail_zh: '' };
  const breaker = vm.backend_breaker || { state: 'closed', open_until: null };
  const repairRunning = repair.state === 'running';
  const switchBusy = Boolean(state.videoSwitching);
  const switchStageText = state.videoSwitchSlow
    ? '仍在处理，请稍候…'
    : '正在验证依赖与模型…（约 3–10 秒）';

  // M2.3 §4.5: filter out uninstalled local_cli unless currently active, then sort green -> orange -> red -> uninstalled (proxy-free first)
  const STATUS_RANK = { green: 0, orange: 1, red: 2, uninstalled: 3 };
  const visibleBackends = backends
    .filter((b) => {
      if (!b) return false;
      const isUninstCli = b.kind === 'local_cli' && (b.installed === false || b.status === 'uninstalled');
      return !isUninstCli || b.id === vm.backend_id;
    })
    .sort((a, b) => {
      const ra = STATUS_RANK[a.status] ?? 9;
      const rb = STATUS_RANK[b.status] ?? 9;
      if (ra !== rb) return ra - rb;
      if (Boolean(a.requires_proxy) !== Boolean(b.requires_proxy)) {
        return a.requires_proxy ? 1 : -1;
      }
      return 0;
    });

  const selectedMode = state.videoDraftMode || vm.mode || 'offline_ocr';
  const selectedBackendId =
    state.videoDraftBackend ||
    vm.backend_id ||
    (visibleBackends[0] ? visibleBackends[0].id : '');
  const selectedEffort = state.videoDraftEffort || vm.reasoning_effort || 'medium';
  const handshakeAutoKey = `${selectedMode}:${selectedBackendId || ''}`;
  // 识图握手与「当时验证的模型」绑定：当前生效模型与上次验证的不一致，
  // 本次进入运维页时自动补跑一次（异步、不阻塞渲染、失败不弹窗打断）
  if (
    isAdmin &&
    !repairRunning &&
    !switchBusy &&
    extendedRepair && state.handshakeAutoKey !== handshakeAutoKey &&
    typeof localStorage !== 'undefined' &&
    localStorage.getItem('vm-handshake-model') !== handshakeAutoKey
  ) {
    state.handshakeAutoKey = handshakeAutoKey;
    localStorage.setItem('vm-handshake-model', handshakeAutoKey);
    queueMicrotask(() => {
      triggerRepair('recheck', null, null, { auto: true });
    });
  }
  const selectedBackend =
    visibleBackends.find((b) => b.id === selectedBackendId) ||
    backends.find((b) => b.id === selectedBackendId) ||
    visibleBackends[0] ||
    null;
  const activeBackend = backends.find((b) => b.id === vm.backend_id) || null;

  const baseBroken = modeChecks.some((c) => c && c.ok === false);
  const activeDeep = vm.mode !== 'offline_ocr';
  const activeUninstalled = Boolean(
    activeDeep && activeBackend && (activeBackend.status === 'uninstalled' || activeBackend.installed === false)
  );
  const backendRed = activeDeep && ((activeBackend && activeBackend.status === 'red') || breaker.state === 'open');
  const backendOrange =
    activeDeep && (activeUninstalled || (activeBackend && activeBackend.status === 'orange'));

  const lampCls = baseBroken ? 'lamp-red' : backendRed || backendOrange ? 'lamp-orange' : 'lamp-green';
  const lampTxt = baseBroken
    ? '基础组件异常'
    : backendRed
      ? '深看模型暂停'
      : activeUninstalled
        ? '需切换模型'
        : backendOrange
          ? '需注意'
          : '运行就绪';

  card.appendChild(
    el('div', { class: 'ph ph-compact-head' }, [
      makeIconTile('video', 'slate'),
      el('h3', { class: 'ph-title', text: '视频画面理解模式' }),
      el('span', { class: `light ${lampCls}`, text: lampTxt }),
      el('div', {
        class: 'muted ph-sub',
        text: `当前生效：${labelOf(VIDEO_MODE_LABELS, vm.mode, '免费离线')}${
          activeDeep && activeBackend
            ? ` · ${activeBackend.name_zh}${
                activeBackend.supports_effort !== false
                  ? ` · 思考强度 ${labelOf(VIDEO_EFFORT_LABELS, vm.reasoning_effort, '中（推荐）')}`
                  : ''
              }`
            : ''
        }`,
      }),
    ])
  );

  // Three side-by-side radio cards (stacked on mobile)
  const modeDefs = [
    {
      id: 'offline_ocr',
      icon: 'shield',
      tone: 'mint',
      title: '免费离线',
      desc: '语音逐字稿 + 关键画面文字，自动合并视听时间轴',
      tag: '免费离线',
    },
    {
      id: 'hybrid_watch',
      icon: 'spark',
      tone: 'sky',
      title: '日常离线 + 重点深看',
      desc: '平时免费，命中关键词或你点名的视频才用模型深看',
      tag: '按次消耗模型额度',
    },
    {
      id: 'full_video_ai',
      icon: 'bolt',
      tone: 'amber',
      title: '全部深看',
      desc: '每条公开视频都用模型拆分镜和实操步骤',
      tag: '消耗模型额度最多',
    },
  ];

  const modeGrid = el(
    'div',
    { class: 'vm-grid', role: 'radiogroup', 'aria-label': '视频画面理解模式选择', 'aria-busy': switchBusy ? 'true' : 'false' },
    modeDefs.map((m) => {
      const isSel = selectedMode === m.id;
      return el(
        'button',
        {
          type: 'button',
          class: isSel ? 'vm-card selected' : 'vm-card',
          role: 'radio',
          'aria-checked': isSel ? 'true' : 'false',
          disabled: !isAdmin || repairRunning || switchBusy,
          onClick: () => {
            if (!isAdmin) return;
            state.videoDraftMode = m.id;
            state.videoLastFailed = null;
            renderRoute({ preserveScroll: true });
          },
        },
        [
          el('div', { class: 'vm-card-head' }, [
            el('div', { class: 'flex-row' }, [
              makeIconTile(m.icon, m.tone, 'sm'),
              el('span', { class: 'vm-card-title', text: m.title }),
            ]),
            el('span', { class: 'vm-radio', 'aria-hidden': 'true' }),
          ]),
          el('p', { class: 'vm-card-desc', text: m.desc }),
          state.videoSwitchingTarget === `mode:${m.id}`
            ? el('span', { class: 'vm-card-tag is-switching' }, [
                el('i', { class: 'vm-opt-spinner', 'aria-hidden': 'true' }),
                '正在切换…',
              ])
            : el('span', { class: 'vm-card-tag', text: m.tag }),
        ]
      );
    })
  );
  card.appendChild(modeGrid);

  // Custom Model Picker Bottom Sheet (M2.9: zero native <select> ugly overflow on mobile)
  const openModelPickerSheet = (list, currentId, onPick) => {
    const dlg = document.getElementById('dlg-model-picker');
    const body = document.getElementById('dlg-model-body');
    const closeBtn = document.getElementById('dlg-model-close');
    if (!dlg || !body) return;

    const pillClsOf = (st) => {
      if (st === 'green') return 'is-green';
      if (st === 'orange') return 'is-orange';
      if (st === 'uninstalled') return 'is-grey';
      return 'is-red';
    };

    const splitModelName = (rawName) => {
      const s = String(rawName || '').trim();
      const m = s.match(/^(.*?)\s*[（(]([^）)]+)[）)]\s*$/);
      if (m && m[1].trim() && m[2].trim()) {
        return { main: m[1].trim(), extra: m[2].trim() };
      }
      return { main: s, extra: '' };
    };

    const items = list.map((b) => {
      const isSel = b.id === currentId;
      const stLabel = labelOf(VIDEO_STATUS_LABELS, b.status, '未知');
      const kindPart =
        b.kind === 'local_cli'
          ? `${labelOf(VIDEO_BACKEND_KIND_LABELS, b.kind, '本机 CLI 订阅')} · ${b.requires_proxy ? '需境外网络' : '免梯子'}`
          : labelOf(VIDEO_EGRESS_LABELS, b.egress, '免梯子直连');
      const inputPart = labelOf(VIDEO_INPUT_LABELS, b.input, '关键帧');
      const { main, extra } = splitModelName(b.name_zh);
      const subParts = [];
      if (extra && extra !== inputPart) subParts.push(extra);
      subParts.push(kindPart);
      subParts.push(inputPart);
      return el(
        'button',
        {
          type: 'button',
          class: isSel ? 'model-opt is-selected' : 'model-opt',
          'data-backend-id': b.id,
          onClick: () => {
            closeDialogWithAnimation(dlg, { onClosed: () => onPick(b.id) });
          },
        },
        [
          el('div', { class: 'model-opt-row1' }, [
            el('span', { class: 'model-opt-name', text: main }),
            el('span', { class: 'model-opt-right' }, [
              el('span', { class: `model-opt-pill ${pillClsOf(b.status)}`, text: stLabel }),
              isSel ? el('span', { class: 'model-opt-check', 'aria-hidden': 'true' }, makeSvgIcon('check')) : null,
            ]),
          ]),
          el('div', { class: 'model-opt-sub', text: subParts.join(' · ') }),
        ]
      );
    });

    body.replaceChildren(...items);
    const onClose = ({ fromDragY = 0, heldAnim = null } = {}) => {
      closeDialogWithAnimation(dlg, { fromDragY, heldAnim });
    };
    const onBackdrop = (ev) => {
      if (ev.target === dlg) onClose();
    };
    if (closeBtn) closeBtn.onclick = () => onClose();
    dlg.onclick = onBackdrop;
    dlg.oncancel = (ev) => {
      ev.preventDefault();
      onClose();
    };
    attachSheetDragToDismiss(dlg, (opts) => onClose(opts));
    openModalDialog(dlg);
    requestAnimationFrame(() => {
      const selNode = body.querySelector('.model-opt.is-selected');
      if (selNode && typeof selNode.scrollIntoView === 'function') {
        selNode.scrollIntoView({ block: 'nearest' });
      }
    });
  };

  let controlsNode = null;
  let effortNode = null;
  let kwNode = null;
  let kwInputRef = null;
  let kwListCount = 0;
  let cliHintNode = null;
  let switchStatusNode = null;
  let metaBarNode = null;
  let privBoxNode = null;
  let breakerNode = null;
  let maintNode = null;
  let handshakeNode = null;
  let spotBoxNode = null;

  // Backend custom trigger button when mode is B or C (M2.9)
  if (selectedMode !== 'offline_ocr') {
    const triggerBtn = el('button', {
      id: 'vm-backend-trigger',
      type: 'button',
      class: 'vm-model-trigger',
      disabled: !isAdmin || repairRunning || switchBusy,
      'aria-haspopup': 'dialog',
      'aria-label': '选择深度看片模型',
      text: selectedBackend ? selectedBackend.name_zh : '请选择深度看片模型',
      onClick: () => {
        if (!isAdmin || repairRunning || switchBusy) return;
        openModelPickerSheet(visibleBackends, selectedBackendId, (pickedId) => {
          state.videoDraftBackend = pickedId;
          state.videoLastFailed = null;
          triggerSwitch(selectedMode, pickedId, selectedEffort, { target: `backend:${pickedId}` });
        });
      },
    });

    const badgeLampCls = (st) => {
      if (st === 'green') return 'lamp-green';
      if (st === 'orange') return 'lamp-orange';
      if (st === 'uninstalled') return 'lamp-grey';
      return 'lamp-red';
    };

    const statusBadge = selectedBackend
      ? el('div', { class: 'flex-row vm-controls-status' }, [
          el('span', {
            class: `light ${badgeLampCls(selectedBackend.status)}`,
            text: `${labelOf(VIDEO_STATUS_LABELS, selectedBackend.status, '未知')} · ${
              selectedBackend.kind === 'local_cli'
                ? labelOf(VIDEO_BACKEND_KIND_LABELS, selectedBackend.kind, '本机 CLI 订阅')
                : labelOf(VIDEO_EGRESS_LABELS, selectedBackend.egress, '直连')
            } · ${labelOf(VIDEO_INPUT_LABELS, selectedBackend.input, '关键帧')}`,
          }),
        ])
      : null;

    controlsNode = el('div', { class: 'vm-controls' }, [
      el('label', { class: 'vm-controls-label', for: 'vm-backend-trigger', text: '深看模型（按出网方式与连通状态标注）' }),
      el('div', { class: 'vm-controls-row' }, [triggerBtn, statusBadge]),
    ]);

    if (selectedBackend && selectedBackend.supports_effort !== false) {
      effortNode = el('div', { class: 'vm-effort-row' }, [
        el('span', { class: 'vm-effort-label', text: '思考强度' }),
        el(
          'div',
          { class: 'seg vm-effort-seg', role: 'radiogroup', 'aria-label': '模型思考强度选择' },
          ['low', 'medium', 'high'].map((eff) =>
            el('button', {
              class: selectedEffort === eff ? 'on' : '',
              type: 'button',
              role: 'radio',
              'aria-checked': selectedEffort === eff ? 'true' : 'false',
              disabled: !isAdmin || repairRunning || switchBusy,
              text: labelOf(VIDEO_EFFORT_LABELS, eff, eff),
              onClick: () => {
                if (!isAdmin) return;
                state.videoDraftEffort = eff;
                state.videoLastFailed = null;
                renderRoute({ preserveScroll: true });
              },
            })
          )
        ),
      ]);
    } else if (selectedBackend) {
      effortNode = el('div', { class: 'vm-effort-readonly', text: '当前模型按默认强度运行，无需调节' });
    }

    // M2.5: Mode B ("日常离线 + 重点深看") interactive keyword tag editor
    if (selectedMode === 'hybrid_watch') {
      const savedKeywords = Array.isArray(vm.deep_keywords) ? vm.deep_keywords : [];
      if (!Array.isArray(state.videoDraftKeywords)) {
        state.videoDraftKeywords = [...savedKeywords];
        state.videoKeywordsBase = [...savedKeywords];
      } else if (
        !state.videoKeywordsDirty &&
        !state.videoKeywordsSaving &&
        vmFetchedAt >= state.videoKeywordsSavedAt &&
        Array.isArray(state.videoKeywordsBase) &&
        sameStringArray(state.videoDraftKeywords, state.videoKeywordsBase)
      ) {
        state.videoDraftKeywords = [...savedKeywords];
        state.videoKeywordsBase = [...savedKeywords];
      }
      const kwList = state.videoDraftKeywords;
      kwListCount = kwList.length;
      const kwInput = el('input', {
        type: 'text',
        class: 'vm-kw-input',
        placeholder: '输入关键词后点「添加」',
        maxlength: '20',
        // 手机键盘不一定有回车键，enterkeyhint 让确认键显示为「完成」，
        // 同时旁边始终有这个「添加」按钮兜底。
        enterkeyhint: 'done',
        autocapitalize: 'off',
        autocorrect: 'off',
        disabled: !isAdmin || repairRunning || switchBusy,
        'aria-label': '添加重点深看关键词',
      });
      kwInputRef = kwInput;
      const addKeyword = () => {
        const raw = kwInput.value.trim();
        if (!raw) return;
        const parts = raw
          .split(/[,，、\n]+/)
          .map((s) => s.trim())
          .filter(Boolean);
        let added = 0;
        for (const p of parts) {
          if (p.length > 20) {
            showToast(`关键词「${p.slice(0, 12)}…」超过 20 字`);
            continue;
          }
          if (kwList.length >= 30) {
            showToast('重点深看关键词最多设置 30 个');
            break;
          }
          if (!kwList.some((x) => x.toLowerCase() === p.toLowerCase())) {
            kwList.push(p);
            added += 1;
          }
        }
        kwInput.value = '';
        if (added > 0) {
          state.videoKwRefocus = true;
          scheduleVideoKeywordsSave();
          renderRoute({ preserveScroll: true });
        }
      };
      kwInput.addEventListener('keydown', (ev) => {
        if (ev.key === 'Enter' || ev.key === ',' || ev.key === '，') {
          ev.preventDefault();
          addKeyword();
        }
      });

      kwNode = el('div', { class: 'vm-kw-box', id: 'vm-keywords-editor' }, [
        el('div', { class: 'vm-kw-head' }, [
          el('span', { class: 'vm-effort-label', text: '重点深看关键词' }),
          el('span', { class: 'muted', text: `${kwList.length} / 30 · 标题或口播命中任一词即自动深看` }),
        ]),
        el('div', { class: 'vm-kw-chips' }, [
          ...kwList.map((kw, idx) =>
            el('span', { class: 'vm-kw-chip' }, [
              el('span', { text: kw }),
              isAdmin
                ? el('button', {
                    type: 'button',
                    class: 'vm-kw-del',
                    'aria-label': `删除关键词 ${kw}`,
                    disabled: repairRunning || switchBusy,
                    text: '×',
                    onClick: () => {
                      kwList.splice(idx, 1);
                      state.videoKwRefocus = true;
                      scheduleVideoKeywordsSave();
                      renderRoute({ preserveScroll: true });
                    },
                  })
                : null,
            ])
          ),
          isAdmin
            ? el('div', { class: 'vm-kw-input-row' }, [
                kwInput,
                el('button', {
                  type: 'button',
                  class: 'btn btn-sm vm-kw-add',
                  text: '添加',
                  'aria-label': '添加关键词',
                  disabled: repairRunning || switchBusy,
                  onClick: () => addKeyword(),
                }),
              ])
            : null,
        ]),
      ]);
    }

    const isUnverifiedCli = Boolean(
      selectedBackend &&
        selectedBackend.kind === 'local_cli' &&
        selectedBackend.status === 'orange' &&
        !(selectedBackend.checks || []).some((c) => c && c.id === 'cli_auth' && c.ok === false)
    );
    if (isUnverifiedCli) {
      cliHintNode = el('div', { class: 'vm-cli-hint' }, [
        makeSvgIcon('spark'),
        el('span', { text: '首次切换将自动验证该工具识图能力（约 15 秒），未安装的工具已自动隐藏。' }),
      ]);
    }
  }

  // Quota & editable daily cap bar + 3-way private vault policy switch (M2.6)
  const used = Number(vm.today_deep_watch?.used ?? 0);
  const savedCap = Number(vm.today_deep_watch?.cap ?? 10);
  const activeCap = state.videoDraftDailyCap !== null ? Number(state.videoDraftDailyCap) : savedCap;
  const savedPrivPolicy = vm.private_video_policy || 'local_offline';
  const selectedPrivPolicy = state.videoDraftPrivatePolicy || savedPrivPolicy;

  const PRIVACY_DESC_MAP = {
    local_offline: '公开收藏视频正常走上方模型；仅独立私密库内的私人视频只在本机免费离线处理（语音转写 + 关键帧文字）',
    local_ollama: '公开收藏视频正常走上方模型；独立私密库内的私人视频仅走本机 Ollama 离线看画面，绝不出网',
    allow_cloud_opt_in: '已选择允许云端深看：放进独立私密库的私人视频也会走上方选中的模型拆解分镜，随时可一键切回离线',
  };

  const capSummaryText =
    activeCap === 0
      ? `今日已深看 ${used} 条 · 每日不限上限`
      : `今日已深看 ${used} 条 / 每日上限 ${activeCap} 条（零点重置）`;

  const capPresets = [
    { val: 10, label: '10 条' },
    { val: 20, label: '20 条' },
    { val: 50, label: '50 条' },
    { val: 0, label: '不限' },
  ];

  const capNumInput = el('input', {
    type: 'number',
    class: 'vm-cap-num',
    inputmode: 'numeric',
    min: '1',
    max: '999',
    maxlength: '3',
    step: '1',
    value: String(activeCap),
    disabled: !isAdmin || repairRunning || switchBusy,
    'aria-label': '自定义每日深看上限（1–999）',
    onChange: (ev) => {
      const raw = String(ev.target.value || '').replace(/\D/g, '').slice(0, 3);
      const n = Number.parseInt(raw, 10);
      if (!raw) {
        ev.target.value = String(activeCap);
        return;
      }
      if (Number.isNaN(n) || n < 1 || n > 999) {
        showToast('每日上限请填 1 到 999 的整数');
        ev.target.value = String(Math.min(999, Math.max(1, Number(activeCap) || 20)));
        return;
      }
      ev.target.value = String(n);
      state.videoDraftDailyCap = n;
      triggerSwitch(selectedMode, selectedBackendId, selectedEffort, { dailyCap: n, target: 'cap:custom' });
    },
  });

  if (switchBusy) {
    switchStatusNode = el('div', { class: 'vm-switch-status', role: 'status', 'aria-live': 'polite' }, [
      el('div', { class: 'vm-switch-bar', 'aria-hidden': 'true' }),
      el('span', { class: 'vm-switch-txt', text: switchStageText }),
    ]);
  }

  metaBarNode = el('div', { class: 'vm-meta-bar', id: 'vm-daily-cap-bar' }, [
    el('span', { class: 'vm-stat', text: capSummaryText }),
    isAdmin && selectedMode !== 'offline_ocr'
      ? el('div', { class: 'vm-cap-controls' }, [
          el('span', { class: 'muted vm-cap-lab', text: '每日上限：' }),
          el(
            'div',
            { class: 'vm-cap-presets' },
            capPresets.map((pr) =>
              el('button', {
                type: 'button',
                class: `vm-cap-pill${activeCap === pr.val ? ' on' : ''}${
                  state.videoSwitchingTarget === `cap:${pr.val}` ? ' is-switching' : ''
                }`,
                disabled: repairRunning || switchBusy,
                text: pr.label,
                onClick: () => {
                  if (repairRunning || switchBusy) return;
                  state.videoDraftDailyCap = pr.val;
                  triggerSwitch(selectedMode, selectedBackendId, selectedEffort, { dailyCap: pr.val, target: `cap:${pr.val}` });
                },
              })
            )
          ),
          el('label', { class: 'vm-cap-custom' }, [
            el('span', { class: 'vm-cap-custom-lab', text: '自定义' }),
            capNumInput,
            el('span', { class: 'vm-cap-custom-lab', text: '条' }),
          ]),
        ])
      : null,
  ]);

  const privSegNode = el(
    'div',
    {
      class: 'seg vm-privacy-seg',
      role: 'radiogroup',
      'aria-label': '私密库视频处理策略选择',
      'aria-busy': switchBusy ? 'true' : 'false',
    },
    ['local_offline', 'local_ollama', 'allow_cloud_opt_in'].map((pol) =>
      el('button', {
        class: `${selectedPrivPolicy === pol ? 'on' : ''}${
          state.videoSwitchingTarget === `priv:${pol}` ? ' is-switching' : ''
        }`,
        type: 'button',
        role: 'radio',
        'aria-checked': selectedPrivPolicy === pol ? 'true' : 'false',
        disabled: !isAdmin || repairRunning || switchBusy,
        text: labelOf(VIDEO_PRIVATE_POLICY_LABELS, pol, pol),
        onClick: () => {
          if (!isAdmin || repairRunning || switchBusy) return;
          state.videoDraftPrivatePolicy = pol;
          state.videoLastFailed = null;
          triggerSwitch(selectedMode, selectedBackendId, selectedEffort, { privPolicy: pol, target: `priv:${pol}` });
        },
      })
    )
  );

  const privSegWrap = el('div', { class: 'vm-privacy-seg-wrap' }, [privSegNode]);

  privBoxNode = el('div', { class: 'vm-privacy-box', id: 'vm-private-policy' }, [
    el('div', { class: 'vm-privacy-head' }, [
      el('div', { class: 'vm-privacy-title-row' }, [
        el('span', { class: 'vm-effort-label', text: '私密库视频处理策略' }),
        el('span', { class: 'vm-privacy-swipe-hint', text: '左右滑切换' }),
      ]),
      privSegWrap,
    ]),
    el('div', {
      class: 'vm-privacy-desc',
      text:
        selectedPrivPolicy === savedPrivPolicy && vm.privacy_note
          ? vm.privacy_note
          : PRIVACY_DESC_MAP[selectedPrivPolicy] || PRIVACY_DESC_MAP.local_offline,
    }),
  ]);

  // 窄屏横向滚动胶囊条：更新左右渐隐遮罩并把当前激活项滚入可视区，避免文字左缘腰斩无提示
  const updatePrivFade = () => {
    const maxScroll = Math.max(0, privSegNode.scrollWidth - privSegNode.clientWidth);
    privSegWrap.classList.toggle('can-scroll-left', maxScroll > 2 && privSegNode.scrollLeft > 4);
    privSegWrap.classList.toggle('can-scroll-right', maxScroll > 2 && privSegNode.scrollLeft < maxScroll - 4);
  };
  privSegNode.addEventListener('scroll', updatePrivFade, { passive: true });
  const syncPrivSegScroll = () => {
    const activeBtn = privSegNode.querySelector('button.on');
    if (activeBtn && privSegNode.scrollWidth > privSegNode.clientWidth) {
      privSegNode.scrollLeft = Math.max(0, activeBtn.offsetLeft - (privSegNode.clientWidth - activeBtn.offsetWidth) / 2);
    }
    updatePrivFade();
  };
  requestAnimationFrame(syncPrivSegScroll);

  // Helper to run switch (with proxy & private-cloud confirmation dialogs when required)
  const triggerSwitch = async (targetMode, targetBackendId, targetEffort = selectedEffort, opts = {}) => {
    const tgtBackend = backends.find((b) => b.id === targetBackendId) || null;
    const tgtPrivPolicy = opts.privPolicy || selectedPrivPolicy;
    const tgtDailyCap =
      opts.dailyCap !== undefined
        ? Number(opts.dailyCap)
        : state.videoDraftDailyCap !== null
          ? Number(state.videoDraftDailyCap)
          : null;
    let confirmProxy = false;
    if (targetMode !== 'offline_ocr' && tgtBackend && tgtBackend.requires_proxy) {
      const ok = await confirmDialog(
        '确认使用境外网络模型',
        '这个模型要开代理才能用。断网时深看会失败，视频本身照常入库。确定继续？',
        '确定继续'
      );
      if (!ok) return;
      confirmProxy = true;
    }
    let confirmPrivateCloud = false;
    if (tgtPrivPolicy === 'allow_cloud_opt_in') {
      const okPriv = await confirmDialog(
        '确认开启私密库云端深看',
        '开启后，你主动放入独立私密库的私人视频也会发送给上方选中的云端模型拆解画面；公开收藏视频不受影响。可随时一键关回本机离线。确定开启？',
        '确定开启'
      );
      if (!okPriv) return;
      confirmPrivateCloud = true;
    }
    state.videoSwitching = true;
    state.videoSwitchingTarget = opts.target || '';
    state.videoSwitchSlow = false;
    const slowTimer = window.setTimeout(() => {
      state.videoSwitchSlow = true;
      if (state.videoSwitching) renderRoute({ preserveScroll: true });
    }, 8000);
    renderRoute({ preserveScroll: true });
    try {
      const payload = { mode: targetMode };
      if (targetMode !== 'offline_ocr' && targetBackendId) {
        payload.backend_id = targetBackendId;
        if (tgtBackend && tgtBackend.supports_effort !== false && targetEffort) {
          payload.reasoning_effort = targetEffort;
        }
      }
      if (targetMode === 'hybrid_watch' && Array.isArray(state.videoDraftKeywords)) {
        cancelVideoKeywordsTimer();
        state.videoKeywordsDirty = false;
        payload.deep_keywords = [...state.videoDraftKeywords];
      }
      if (targetMode !== 'offline_ocr' && tgtDailyCap !== null) {
        payload.daily_cap = tgtDailyCap;
      }
      if (tgtPrivPolicy !== savedPrivPolicy || state.videoDraftPrivatePolicy !== null) {
        payload.private_video_policy = tgtPrivPolicy;
      }
      if (confirmProxy) {
        payload.confirm_proxy = true;
      }
      if (confirmPrivateCloud) {
        payload.confirm_private_cloud = true;
      }
      await apiFetch('/api/ops/video-mode', { method: 'POST', body: payload });
      state.videoDraftMode = null;
      state.videoDraftBackend = null;
      state.videoDraftEffort = null;
      state.videoDraftKeywords = null;
      state.videoKeywordsBase = null;
      state.videoKeywordsDirty = false;
      state.videoDraftDailyCap = null;
      state.videoDraftPrivatePolicy = null;
      state.videoLastFailed = null;
      state.videoHintZh = '';
      window.clearTimeout(slowTimer);
      state.videoSwitching = false;
      state.videoSwitchingTarget = '';
      state.videoSwitchSlow = false;
      showToast(`已切换为 ${labelOf(VIDEO_MODE_LABELS, targetMode, targetMode)}`);
      await refreshFaults({ force: true });
      await renderRoute({ preserveScroll: true });
      // 模型/模式变了：识图握手必须按新模型重验一次（同模型不重复跑）
      const handshakeKey = `${targetMode}:${targetBackendId || ''}`;
      if (extendedRepair && typeof localStorage !== 'undefined' && localStorage.getItem('vm-handshake-model') !== handshakeKey) {
        localStorage.setItem('vm-handshake-model', handshakeKey);
        triggerRepair('recheck', null, null, { auto: true });
      }
    } catch (err) {
      window.clearTimeout(slowTimer);
      state.videoSwitching = false;
      state.videoSwitchingTarget = '';
      state.videoSwitchSlow = false;
      if (err.code === 'VIDEO_MODE_DEPS_NOT_READY') {
        state.videoDraftMode = null;
        state.videoDraftBackend = null;
        state.videoDraftEffort = null;
        state.videoDraftDailyCap = null;
        state.videoDraftPrivatePolicy = null;
        state.videoLastFailed = Array.isArray(err.detail?.failed_checks) ? err.detail.failed_checks : [];
        showToast('依赖体检未通过，已保持原来的模式不变');
        renderRoute({ preserveScroll: true });
      } else {
        showToast(formatActionErrorZh('切换模式', err));
      }
    }
  };

  // Helper to run whitelisted repair action
  const triggerRepair = async (action, target = null, backendId = null, { auto = false } = {}) => {
    try {
      const body = { action };
      if (target) body.target = target;
      if (backendId) body.backend_id = backendId;
      if (auto) body.auto = true;
      const manualCheck = action === 'recheck' && !auto && !backendId && !target;
      const endpoint = manualCheck ? '/api/ops/video-mode/recheck' : '/api/ops/video-mode/repair';
      const { data: r } = await apiFetch(endpoint, { method: 'POST', body });
      if (action === 'install_hint' && r?.hint_zh) {
        state.videoHintZh = r.hint_zh;
        if (!auto) showToast('已生成对应系统的安装指引');
      } else if (action === 'clean_temp') {
        if (!auto) showToast(r?.tail_zh || '临时文件清理完成');
      } else if (action === 'recheck') {
        const checks = r?.snapshot?.mode_checks;
        const verified = r?.action === 'recheck' && r.state === 'ok' && Array.isArray(checks) &&
          checks.length > 0 && checks.every(c => c?.ok === true) && (!manualCheck || r.passed === true);
        if (verified) state.videoLastFailed = null;
        if (!auto) showToast(verified ? '视频基础组件复检通过' : '依赖未通过或结果不完整，请核对运维详情');
      } else {
        if (!auto) showToast(`已启动「${labelOf(VIDEO_REPAIR_ACTION_LABELS, action, '依赖修复')}」`);
      }
      await refreshFaults({ force: true });
      await renderRoute({ preserveScroll: true });
    } catch (err) {
      if (!auto) showToast(formatActionErrorZh('修复操作', err));
    } finally {
      if (action === 'recheck' && state.handshakeLocal === 'verifying') {
        state.handshakeLocal = '';
        await renderRoute({preserveScroll:true});
      }
    }
  };

  // Breaker notice
  if (breaker.state === 'open') {
    const sug = vm.switch_suggestion || { mode: 'offline_ocr', backend_id: null, name_zh: '免费离线' };
    breakerNode = el('div', { class: 'fault-row fault-orange mb-8' }, [
      el('span', {
        text: `深度看片模型连续出错已暂停，预计 ${fmtHHMM(breaker.open_until)} 自动恢复（新视频仍照常离线入库）`,
      }),
      isAdmin
        ? el('button', {
            class: 'btn btn-sm pri',
            type: 'button',
            disabled: repairRunning || switchBusy,
            text: '切回免梯子方案',
            onClick: (ev) =>
              withBusyButton(ev.currentTarget, '切换中…', () => triggerSwitch(sug.mode || 'offline_ocr', sug.backend_id)),
          })
        : null,
    ]);
  }

  // 维护工具条（次级操作）：选项改动已自动生效，这里只留依赖异常时手动兜底
  if (isAdmin) {
    maintNode = el('div', { class: 'vm-maintenance' }, [
      el('span', { class: 'vm-maint-title', text: '维护' }),
      el('div', { class: 'vm-maint-acts' }, [
        el('button', {
          class: 'vm-maint-link',
          type: 'button',
          disabled: repairRunning || switchBusy,
          text: '重新检测',
          onClick: (ev) => withBusyButton(ev.currentTarget, '检测中…', () => triggerRepair('recheck')),
        }),
        extendedRepair ? el('span', { class: 'vm-maint-sep', 'aria-hidden': 'true', text: '·' }) : null,
        extendedRepair ? el('button', {
          class: 'vm-maint-link',
          type: 'button',
          disabled: repairRunning || switchBusy,
          text: '清理临时文件',
          onClick: (ev) => withBusyButton(ev.currentTarget, '清理中…', () => triggerRepair('clean_temp')),
        }) : null,
      ]),
    ]);
  }

  // 识图握手：模型/模式一变就自动重验，因此不再常驻状态卡。
  // 只在「明确失败」时留一条精简提示——否则用户要等到出片时才发现模型不能读图。
  const handshake = vm.vision_handshake || null;
  const handshakeState = state.handshakeLocal || (handshake && handshake.state) || '';
  if (isAdmin && handshakeState === 'failed') {
    // 只保留失败态的文案：其它三态由自动重验在背后处理，不再占用页面
    const hs = {
      title: (handshake && handshake.reason_zh) || '当前模型无法识图',
      sub: extendedRepair ? '换模型或切模式会自动重验，也可以现在重试' : '手动复检后请核对识图状态和基础组件结果。',
    };
    handshakeNode = el('div', { class: `vm-handshake is-${handshakeState}`, role: 'status', 'aria-live': 'polite' }, [
      el('span', { class: 'vm-handshake-dot', 'aria-hidden': 'true' }),
      el('div', { class: 'vm-handshake-body' }, [
        el('strong', { class: 'vm-handshake-title', text: hs.title }),
        el('span', { class: 'vm-handshake-sub', text: hs.sub }),
      ]),
      handshakeState === 'passed'
        ? null
        : el('button', {
            class: 'btn btn-sm vm-handshake-retry',
            type: 'button',
            disabled: repairRunning || switchBusy || handshakeState === 'verifying',
            text: handshakeState === 'verifying' ? '验证中…' : '再试一次',
            onClick: () => {
              // 乐观更新：先本地切到验证中，再触发 recheck
              state.handshakeLocal = 'verifying';
              renderRoute({ preserveScroll: true });
              triggerRepair('recheck');

            },
          }),
    ]);
  }

  // M2.5: 3-in-1 Spot Deep Watch bar (paste link / pick from inspirations / copy AI prompt)
  if (selectedMode !== 'offline_ocr') {
    const aiPromptText = '请帮我把这条视频入库并立即深度看片拆解分镜和实操步骤：<粘贴视频分享链接>';
    const syncLabels = getSyncFamilies().map((f) => f.label);
    const spotPlaceholder = syncLabels.length
      ? `粘贴 ${syncLabels[0]}/YouTube/${syncLabels.slice(1).join('/')}/播客链接`
      : '粘贴视频或播客分享链接';
    const spotInput = el('input', {
      type: 'text',
      class: 'vm-spot-input',
      value: state.spotUrlInput || '',
      placeholder: spotPlaceholder,
      disabled: !isAdmin || repairRunning || switchBusy,
      'aria-label': '粘贴视频分享链接点名深看',
      onInput: (ev) => {
        state.spotUrlInput = ev.target.value;
      },
    });
    let spotBtn = null;
    const submitSpotUrl = async () => {
      const txt = (spotInput.value || '').trim();
      if (!txt) {
        showToast('请先粘贴视频分享链接');
        return;
      }
      await withBusyButton(spotBtn, '提交中…', async () => {
        try {
          const { data: r } = await apiFetch('/api/ops/media/deep-watch-url', {
            method: 'POST',
            body: { url_text: txt, auto_ingest: true },
          });
          state.spotUrlInput = '';
          state.spotHintZh = r?.message_zh || '已加入深度看片队列';
          showToast(state.spotHintZh);
          await renderRoute({ preserveScroll: true });
        } catch (err) {
          state.spotHintZh = formatActionErrorZh('点名深看', err);
          showToast(state.spotHintZh);
          await renderRoute({ preserveScroll: true });
        }
      });
    };
    spotInput.addEventListener('keydown', (ev) => {
      if (ev.key === 'Enter') {
        ev.preventDefault();
        submitSpotUrl();
      }
    });

    spotBoxNode = el('div', { class: 'vm-spot-box', id: 'vm-spot-watch' }, [
      el('div', { class: 'vm-kw-head' }, [
        el('span', { class: 'vm-effort-label', text: '点名某条视频深度看片' }),
        helpButton('spotWatch', '查看点名看片怎么用'),
      ]),
      el('div', { class: 'vm-spot-main' }, [
        el('div', { class: 'vm-spot-row' }, [
          spotInput,
          isAdmin
            ? (spotBtn = el('button', {
                class: 'btn btn-sm btn-coral vm-spot-primary',
                type: 'button',
                disabled: repairRunning || switchBusy,
                text: '点名深看',
                onClick: submitSpotUrl,
              }))
            : null,
        ]),
        el('div', { class: 'vm-spot-links' }, [
          el('button', {
            class: 'vm-spot-link',
            type: 'button',
            text: '去选题弹药库挑视频 →',
            onClick: () => navigateTarget('#/inspirations'),
          }),
          el('span', { class: 'vm-spot-sep', 'aria-hidden': 'true', text: '·' }),
          el('button', {
            class: 'vm-spot-link',
            type: 'button',
            text: '复制 AI 点名口令',
            onClick: () => copyText(aiPromptText, '已复制点名口令，发给主助理私聊或发到本群均可'),
          }),
        ]),
      ]),
      state.spotHintZh ? el('div', { class: 'vm-spot-hint', text: state.spotHintZh }) : null,
    ]);
  }

  // 常驻状态/告警条始终外置在折叠区外，手机端不被默认折叠遮盖
  if (switchStatusNode) card.appendChild(switchStatusNode);
  if (cliHintNode) card.appendChild(cliHintNode);
  if (breakerNode) card.appendChild(breakerNode);
  if (handshakeNode) card.appendChild(handshakeNode);

  // 桌面 2 列配置栅格 + 手机端 2 组受控折叠（状态持久化在 state.gatherFolds，renderRoute 不弹回）
  const compactModelName = (raw) => {
    const s = String(raw || '').trim();
    const m = s.match(/^(.*?)\s*[（(][^）)]+[）)]\s*$/);
    const noParen = m && m[1].trim() ? m[1].trim() : s;
    const parts = noParen.split(/\s*·\s*/).filter(Boolean);
    return parts.length > 1 ? parts[parts.length - 1] : noParen;
  };
  const rulesSummaryParts = [];
  if (selectedMode !== 'offline_ocr') {
    if (selectedBackend) rulesSummaryParts.push(compactModelName(selectedBackend.name_zh));
    if (selectedMode === 'hybrid_watch') rulesSummaryParts.push(`${kwListCount} 词`);
  }
  rulesSummaryParts.push(activeCap === 0 ? '上限不限' : `上限 ${activeCap}`);
  if (selectedMode === 'offline_ocr') {
    rulesSummaryParts.push(
      selectedPrivPolicy === 'local_ollama'
        ? '私密 Ollama'
        : selectedPrivPolicy === 'allow_cloud_opt_in'
          ? '私密云端'
          : '私密离线'
    );
  }
  const vmRulesSummary = rulesSummaryParts.join(' · ');

  const makeVmFold = (foldKey, title, summary, bodyChildren, onOpen = null) => {
    const isOpen = Boolean(state.gatherFolds && state.gatherFolds[foldKey]);
    const bodyId = `vm-fold-body-${foldKey}`;
    const trigger = el(
      'button',
      {
        type: 'button',
        class: 'vm-fold-trigger',
        'aria-expanded': isOpen ? 'true' : 'false',
        'aria-controls': bodyId,
      },
      [
        el('span', { class: 'vm-fold-title', text: title }),
        el('span', { class: 'vm-fold-meta' }, [
          summary ? el('span', { class: 'vm-fold-summary', text: summary }) : null,
          el('span', { class: 'vm-fold-chevron', 'aria-hidden': 'true' }, makeSvgIcon('chevron-down')),
        ]),
      ]
    );
    const body = el('div', { class: 'vm-fold-body', id: bodyId }, bodyChildren.filter(Boolean));
    const wrap = el(
      'div',
      {
        class: 'vm-fold',
        'data-fold': foldKey,
        'data-open': isOpen ? 'true' : 'false',
      },
      [trigger, body]
    );
    trigger.addEventListener('click', () => {
      if (!state.gatherFolds) state.gatherFolds = { vmRules: false, vmSpot: false };
      const next = !Boolean(state.gatherFolds[foldKey]);
      state.gatherFolds[foldKey] = next;
      wrap.setAttribute('data-open', next ? 'true' : 'false');
      trigger.setAttribute('aria-expanded', next ? 'true' : 'false');
      if (next && typeof onOpen === 'function') onOpen();
    });
    return wrap;
  };

  const rulesChildren = [controlsNode, effortNode, kwNode, metaBarNode, privBoxNode, maintNode].filter(Boolean);
  const foldNodes = [
    makeVmFold('vmRules', '深看模型与触发规则', vmRulesSummary, rulesChildren, () => {
      requestAnimationFrame(syncPrivSegScroll);
    }),
  ];
  if (spotBoxNode) {
    foldNodes.push(makeVmFold('vmSpot', '点名某条视频深看', '粘贴链接 / 弹药库挑片', [spotBoxNode]));
  }
  card.appendChild(
    el('div', { class: selectedMode === 'offline_ocr' ? 'vm-config-grid is-offline' : 'vm-config-grid' }, foldNodes)
  );

  if (state.videoKwRefocus && kwInputRef) {
    state.videoKwRefocus = false;
    requestAnimationFrame(() => {
      if (document.contains(kwInputRef) && !kwInputRef.disabled) {
        kwInputRef.focus({ preventScroll: true });
      }
    });
  }

  // Failed checks list (merge base checks + selected backend checks + recent 409 failed checks)
  const failedMap = new Map();
  for (const c of modeChecks) {
    if (c && c.ok === false) failedMap.set(c.id, { ...c, highlight: false });
  }
  if (selectedMode !== 'offline_ocr' && selectedBackend && Array.isArray(selectedBackend.checks)) {
    for (const c of selectedBackend.checks) {
      if (c && c.ok === false) failedMap.set(c.id, { ...c, highlight: false });
    }
  }
  if (Array.isArray(state.videoLastFailed)) {
    for (const c of state.videoLastFailed) {
      if (c && c.id) failedMap.set(c.id, { ...c, highlight: true });
    }
  }

  const failedList = [...failedMap.values()];
  if (failedList.length > 0) {
    const sug = vm.switch_suggestion || { mode: 'offline_ocr', backend_id: null, name_zh: '免费离线' };
    const checksBox = el('div', { class: 'vm-checks' });
    if (Array.isArray(state.videoLastFailed) && state.videoLastFailed.length > 0) {
      checksBox.appendChild(
        el('div', { class: 'muted', text: '以下依赖体检未通过，已保持原来的模式不变：' })
      );
    }
    for (const chk of failedList) {
      const fixBtns = [];
      if (isAdmin) {
        const fixStr = String(chk.fix || '');
        if (extendedRepair && fixStr.startsWith('install_hint:')) {
          const tgt = fixStr.split(':')[1] || 'ffmpeg';
          fixBtns.push(
            el('button', {
              class: 'btn btn-sm',
              type: 'button',
              disabled: repairRunning || switchBusy,
              text: '查看安装方法',
              onClick: (ev) => withBusyButton(ev.currentTarget, '获取中…', () => triggerRepair('install_hint', tgt)),
            })
          );
          if (tgt === 'whisper') {
            fixBtns.push(
              el('button', {
                class: 'btn btn-sm pri',
                type: 'button',
                disabled: repairRunning || switchBusy,
                text: '下载缺失组件',
                onClick: (ev) => withBusyButton(ev.currentTarget, '下载中…', () => triggerRepair('fetch_models')),
              })
            );
          }
        } else if (extendedRepair && fixStr === 'ollama_pull') {
          fixBtns.push(
            el('button', {
              class: 'btn btn-sm pri',
              type: 'button',
              disabled: repairRunning || switchBusy,
              text: '下载本机视觉模型',
              onClick: (ev) => withBusyButton(ev.currentTarget, '下载中…', () => triggerRepair('ollama_pull')),
            })
          );
        } else if (fixStr === 'switch_suggestion') {
          fixBtns.push(
            el('button', {
              class: 'btn btn-sm pri',
              type: 'button',
              disabled: repairRunning || switchBusy,
              text: '切回免梯子方案',
              onClick: (ev) =>
                withBusyButton(ev.currentTarget, '切换中…', () => triggerSwitch(sug.mode || 'offline_ocr', sug.backend_id)),
            })
          );
        }
        fixBtns.push(
          el('button', {
            class: 'btn btn-sm',
            type: 'button',
            disabled: repairRunning || switchBusy,
            text: '重新检测',
            onClick: (ev) => withBusyButton(ev.currentTarget, '检测中…', () => triggerRepair('recheck')),
          })
        );
      }

      const rowCls = [
        'vm-check-row',
        chk.level === 'orange' ? 'is-orange' : '',
        chk.highlight ? 'is-highlight' : '',
      ]
        .filter(Boolean)
        .join(' ');
      checksBox.appendChild(
        el('div', { class: rowCls }, [
          el('span', {
            text: `${labelOf(VIDEO_CHECK_LABELS, chk.id, '依赖检测')}：${chk.message_zh || '检测未通过'}`,
          }),
          fixBtns.length ? el('div', { class: 'flex-row' }, fixBtns) : null,
        ])
      );
    }
    card.appendChild(checksBox);
  }

  // Install hint box
  if (state.videoHintZh) {
    card.appendChild(el('div', { class: 'vm-hint-box', text: state.videoHintZh }));
  }

  // Repair progress / tail display
  if (repairRunning || (repair.tail_zh && repair.state && repair.state !== 'idle')) {
    const repLabel = labelOf(VIDEO_REPAIR_ACTION_LABELS, repair.action, '依赖修复');
    const stText =
      repair.state === 'running'
        ? `正在执行「${repLabel}」…`
        : repair.state === 'ok'
          ? `最近修复「${repLabel}」已完成`
          : `最近修复「${repLabel}」未成功`;
    card.appendChild(
      el('div', { class: 'vm-repair-box' }, [
        el('div', { class: 'vm-repair-head' }, [
          repairRunning ? el('span', { class: 'vm-spin', 'aria-hidden': 'true' }) : null,
          el('span', { text: stText }),
        ]),
        repair.tail_zh ? el('pre', { class: 'vm-tail', text: repair.tail_zh }) : null,
      ])
    );
    if (repairRunning) {
      state.videoPollTimer = setTimeout(() => {
        if (location.hash.startsWith('#/ops')) {
          renderRoute();
        }
      }, 3000);
    }
  }

  return card;
}

export function buildMediaIngestCard({ vm, ytdlpInfo, recentItems, isAdmin }) {
  const card = el('article', { class: 'panel media-ingest-card', id: 'card-media-ingest' });
  const curMode = vm?.mode || 'offline_ocr';
  const isOfflineMode = curMode === 'offline_ocr';
  const yInstalled = ytdlpInfo ? Boolean(ytdlpInfo.installed) : null;
  const yTooOld = Boolean(ytdlpInfo?.too_old);

  const ingestSyncLabels = getSyncFamilies().map((f) => f.label);
  const ytdlpPill =
    yInstalled === true && !yTooOld
      ? el('span', { class: 'light lamp-green', text: `yt-dlp ${ytdlpInfo.version || '已就绪'}` })
      : yInstalled === true && yTooOld
        ? el('span', { class: 'light lamp-orange', text: `yt-dlp ${ytdlpInfo.version || '版本偏旧'}` })
        : yInstalled === false
          ? el('span', {
              class: 'light lamp-orange',
              text: ingestSyncLabels.length
                ? `未装 yt-dlp（${ingestSyncLabels.join('/')}仍可用）`
                : '未装 yt-dlp',
            })
          : el('span', { class: 'light lamp-grey', text: '全网链接提取' });

  const helpBtn = helpButton('mediaIngest', '查看全网音视频一键入库说明');
  helpBtn.classList.add('ph-head-help');

  card.appendChild(
    el('div', { class: 'ph ph-compact-head' }, [
      makeIconTile('bolt', 'coral', 'sm'),
      el('h3', { class: 'ph-title', text: '全网音视频一键入库' }),
      el('div', { class: 'ph-head-end' }, [ytdlpPill, helpBtn]),
      el('div', {
        class: 'muted ph-sub',
        text: ingestSyncLabels.length
          ? `支持 ${ingestSyncLabels[0]} / YouTube / ${ingestSyncLabels.slice(1).join(' / ')}等千站`
          : '支持主流音视频与播客平台千站',
      }),
    ])
  );

  if (yInstalled === false) {
    card.appendChild(
      el('div', { class: 'fault-row fault-orange mb-12' }, [
        el('span', {
          text: '装好免费开源的 yt-dlp 后即可直接提取 YouTube / 播客 / 千站链接：macOS 执行 uv tool install yt-dlp，Windows 执行 winget install yt-dlp.yt-dlp Gyan.FFmpeg',
        }),
        el('button', {
          class: 'btn btn-sm',
          type: 'button',
          text: '复制安装命令',
          onClick: () => copyText('uv tool install yt-dlp', '已复制 yt-dlp 安装命令'),
        }),
      ])
    );
  }

  const urlInput = el('textarea', {
    class: 'media-url-input',
    id: 'inp-media-url',
    rows: '2',
    placeholder: '粘贴视频链接或分享口令',
    disabled: !isAdmin,
    'aria-label': '粘贴全网音视频链接',
    value: state.mediaUrlInput || '',
    onInput: (ev) => {
      state.mediaUrlInput = ev.target.value;
    },
  });

  const deepCheckbox = el('input', {
    type: 'checkbox',
    id: 'chk-media-deep',
    disabled: !isAdmin || isOfflineMode,
  });
  deepCheckbox.checked = !isOfflineMode && Boolean(state.mediaUrlWantDeep);
  deepCheckbox.addEventListener('change', () => {
    state.mediaUrlWantDeep = Boolean(deepCheckbox.checked);
  });

  const statusBox = el('div', {
    class: state.mediaUrlHint ? `media-ingest-hint is-${state.mediaUrlHintTone || 'info'}` : 'media-ingest-hint hidden',
    text: state.mediaUrlHint || '',
  });
  const recentHost = el('div', { class: 'media-recent-host', id: 'media-recent-list' });

  const renderRecentList = (items) => {
    recentHost.replaceChildren();
    const list = Array.isArray(items) ? items.slice(0, 5) : [];
    if (!list.length) {
      recentHost.appendChild(el('div', { class: 'muted', text: '暂无入库记录，粘贴链接即可体验。' }));
      return;
    }
    recentHost.appendChild(el('div', { class: 'muted mb-8', text: `最近 ${list.length} 条入库进度` }));
    recentHost.appendChild(
      el(
        'div',
        { class: 'stack' },
        list.map((j) => {
          const platLbl = labelOf(PLATFORM_LABELS, j.platform || j.source_platform, '全网音视频');
          const stLbl = labelOf(INGEST_JOB_STATE_LABELS, j.state, j.state || '排队中');
          const tierLbl = j.media_tier !== null && j.media_tier !== undefined ? MEDIA_TIER_LABELS[j.media_tier] : null;
          // 已完成（INDEXED/COMPILED）的任务不再显示历史错误码：
          // 关键帧可能先被仲裁延后、随后重试成功，last_error_code 会一直停在
          // KEYFRAMES_DEFERRED_*，若照旧拼上去，界面会长期显示「排队中」误导用户。
          const jobDone = j.state === 'INDEXED' || j.state === 'COMPILED';
          const chipCls = jobDone
            ? 'chip-green'
            : j.state === 'DEAD_LETTER'
              ? 'chip-red'
              : 'chip-info';
          return el('div', { class: 'row-item media-job-row' }, [
            el('div', { class: 'ops-row-body' }, [
              el('div', { class: 'flex-row' }, [
                el('span', { class: 'chip chip-muted', text: platLbl }),
                el('strong', { text: safeTruncate(j.title_or_url || j.title || '音视频链接', 32) }),
              ]),
              el('div', {
                class: 'muted',
                text: `${fmtTime(j.updated_at || j.created_at)}${tierLbl ? ` · ${tierLbl}` : ''}${!jobDone && j.error_code ? ` · ${describeCodeZh(j.error_code)}` : ''}`,
              }),
            ]),
            el('span', { class: `chip ${chipCls}`, text: stLbl }),
          ]);
        })
      )
    );
  };

  renderRecentList(recentItems);

  const scheduleMediaPoll = (items) => {
    if (state.mediaPollTimer) {
      clearTimeout(state.mediaPollTimer);
      state.mediaPollTimer = null;
    }
    const hasActive = (items || []).some(
      (j) => j && j.state && j.state !== 'INDEXED' && j.state !== 'DEAD_LETTER'
    );
    if (!hasActive) return;
    state.mediaPollTimer = setTimeout(async () => {
      if (!location.hash.startsWith('#/ops')) return;
      try {
        const { data } = await apiFetch('/api/ops/ingest/media-url/recent');
        const nextItems = data?.items || [];
        renderRecentList(nextItems);
        scheduleMediaPoll(nextItems);
      } catch {
        // ignore transient poll error
      }
    }, 5000);
  };
  scheduleMediaPoll(recentItems);

  const submitBtn = el('button', {
    class: 'btn btn-sm btn-coral',
    type: 'button',
    id: 'btn-media-ingest-submit',
    disabled: !isAdmin,
    text: '一键入库',
    onClick: () => {
      const txt = (urlInput.value || '').trim();
      if (!txt) {
        showToast('请先粘贴音视频链接或分享口令');
        return;
      }
      withBusyButton(submitBtn, '入库中…', async () => {
        try {
          const { data: r } = await apiFetch('/api/ops/ingest/media-url', {
            method: 'POST',
            body: {
              url_text: txt,
              want_deep_watch: !isOfflineMode && Boolean(deepCheckbox.checked),
            },
          });
          state.mediaUrlInput = '';
          urlInput.value = '';
          const platName = labelOf(PLATFORM_LABELS, r?.platform, '全网音视频');
          state.mediaUrlHint =
            r?.status === 'duplicate'
              ? `该内容已在知识库中（${platName}），未重复入库`
              : `已提交「${platName}」入库排队，系统将自动提取文字/字幕并归档`;
          state.mediaUrlHintTone = 'ok';
          statusBox.textContent = state.mediaUrlHint;
          statusBox.className = 'media-ingest-hint is-ok';
          showToast(r?.status === 'duplicate' ? '该内容已在知识库中' : '已提交入库排队');
          const rec = await apiFetch('/api/ops/ingest/media-url/recent').catch(() => null);
          if (rec?.data?.items) {
            renderRecentList(rec.data.items);
            scheduleMediaPoll(rec.data.items);
          }
        } catch (err) {
          state.mediaUrlHint = formatActionErrorZh('一键入库', err);
          state.mediaUrlHintTone = 'err';
          statusBox.textContent = state.mediaUrlHint;
          statusBox.className = 'media-ingest-hint is-err';
          showToast(state.mediaUrlHint);
        }
      });
    },
  });

  const formNode = el('div', { class: 'media-ingest-form' }, [
    urlInput,
    el('div', { class: 'media-ingest-controls' }, [
      el('label', { class: isOfflineMode ? 'media-deep-opt is-disabled' : 'media-deep-opt', for: 'chk-media-deep' }, [
        deepCheckbox,
        el('span', { text: '入库后立即深度看片' }),
        isOfflineMode
          ? el('span', { class: 'muted', text: '离线模式不支持，切混动后可勾选' })
          : null,
      ]),
      submitBtn,
    ]),
    statusBox,
  ]);
  card.appendChild(el('div', { class: 'media-ingest-split' }, [formNode, recentHost]));
  return card;
}
