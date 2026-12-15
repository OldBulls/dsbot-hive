/**
 * 运维 · 平台登录态续签弹窗（views/ops/gather.js）
 */
import { el, labelOf } from '../../components/dom.js';
import { PLATFORM_LABELS, describeCodeZh } from '../../components/i18n.js';
import { closeDialogWithAnimation, openModalDialog } from '../../components/dialog.js';
import { fmtCountdown } from '../../components/format.js';
import { getEgoLiteDownloadUrl } from '../../components/platforms.js';
import { state, apiFetch, refreshFaults, renderRoute } from '../../components/api.js';

let qrTickTimer = null;
let qrPollTimer = null;

export function stopQrTimers() {
  clearInterval(qrTickTimer);
  clearInterval(qrPollTimer);
  qrTickTimer = null;
  qrPollTimer = null;
}

export function openQrFlowDialog(platform, existingSession = null) {
  stopQrTimers();
  const dlg = document.getElementById('dlg-qr');
  const titleEl = document.getElementById('dlg-qr-title');
  const bodyEl = document.getElementById('dlg-qr-body');
  const footEl = document.getElementById('dlg-qr-foot');
  const pName = labelOf(PLATFORM_LABELS, platform, platform);
  titleEl.textContent = `${pName} · 复用 ego-lite / 扫码登录`;

  let localRemaining = existingSession?.remaining_sec || 300;
  let currentSession = existingSession;

  const closeDlg = () => {
    stopQrTimers();
    closeDialogWithAnimation(dlg);
  };
  dlg.oncancel = (ev) => {
    ev.preventDefault();
    closeDlg();
  };
  dlg.onclick = (ev) => {
    if (ev.target === dlg) closeDlg();
  };

  const renderState = (mode, extraText = '') => {
    bodyEl.replaceChildren();
    footEl.replaceChildren();

    const triggerStart = async (allowFallback = false) => {
      renderState('starting');
      try {
        const { data } = await apiFetch(`/api/ops/login/${encodeURIComponent(platform)}/start`, {
          method: 'POST',
          body: allowFallback ? { allow_fallback: true } : {},
        });
        currentSession = data;
        if (data.state === 'verified' && data.verified) {
          stopQrTimers();
          renderState(
            'verified',
            `已直接复用 ego-lite 登录态：${data.account_label || '已登录'}（无需重新扫码）`
          );
          await refreshFaults({ force: true });
          return;
        }
        localRemaining = Number(data.remaining_sec || 300);
        startPolling();
        renderState(data.state === 'starting' ? 'starting' : 'open');
      } catch (err) {
        if (err.code === 'EGO_BROWSER_NOT_RUNNING') {
          renderState('ego_stopped', err.message || '检测到已安装 ego-lite 但当前未启动');
        } else {
          renderState('failed', err.message || '连接登录通道失败，请稍后重试');
        }
      }
    };

    if (mode === 'confirm') {
      const egoSt = state.egoLite?.state;
      bodyEl.appendChild(
        el('p', {
          text:
            egoSt === 'not_installed'
              ? '当前未检测到 ego-lite 浏览器，系统将自动通过备用登录通道完成授权（不会阻断使用）。'
              : '系统会优先直接复用本机 ego-lite 浏览器里的已登录状态，无需重复扫码。',
        })
      );
      bodyEl.appendChild(
        el('p', {
          class: 'muted',
          text:
            egoSt === 'not_installed'
              ? '优先使用 ego-lite 浏览器可直接复用登录态、免重复扫码更方便，可随时前往官网下载安装。'
              : '如果 ego-lite 里还没登录或已过期，会在 Mac Mini 的 ego-lite 标签页打开平台页面，5 分钟内扫码确认后点「我已扫码，验证登录」即可。',
        })
      );
      if (egoSt === 'not_installed') {
        bodyEl.appendChild(
          el('p', null, [
            el('a', {
              href: getEgoLiteDownloadUrl(),
              target: '_blank',
              rel: 'noopener noreferrer',
              text: '前往下载 ego-lite 浏览器 ↗',
            }),
          ])
        );
      }
      footEl.appendChild(el('button', { class: 'btn btn-sm', type: 'button', text: '取消', onClick: closeDlg }));
      footEl.appendChild(
        el('button', {
          class: 'btn btn-sm pri',
          type: 'button',
          text: egoSt === 'not_installed' ? '使用备用通道登录' : '检测并复用 ego-lite 登录',
          onClick: () => triggerStart(false),
        })
      );
      return;
    }

    if (mode === 'ego_stopped') {
      bodyEl.appendChild(
        el('p', {
          class: 'text-danger',
          text: extraText || '检测到本机已安装 ego-lite，但当前未启动。',
        })
      );
      bodyEl.appendChild(
        el('p', {
          class: 'muted',
          text: '建议先在 Mac Mini 打开 ego-lite 浏览器再点「重试连接」（免重复扫码更方便）；如暂时不想打开，也可临时切备用通道。',
        })
      );
      footEl.appendChild(el('button', { class: 'btn btn-sm', type: 'button', text: '取消', onClick: closeDlg }));
      footEl.appendChild(
        el('button', {
          class: 'btn btn-sm',
          type: 'button',
          text: '临时改用备用通道',
          onClick: () => triggerStart(true),
        })
      );
      footEl.appendChild(
        el('button', {
          class: 'btn btn-sm pri',
          type: 'button',
          text: '已打开 ego-lite，重试',
          onClick: () => triggerStart(false),
        })
      );
      return;
    }

    if (mode === 'starting') {
      bodyEl.appendChild(el('p', { text: '正在连接本机 ego-lite 检测登录态，请稍候…' }));
      bodyEl.appendChild(el('p', { class: 'muted', text: '若已登录将自动复用；未登录则会在 ego-lite 中打开登录标签页。' }));
      footEl.appendChild(
        el('button', {
          class: 'btn btn-sm',
          type: 'button',
          text: '取消',
          onClick: async () => {
            try {
              await apiFetch(`/api/ops/login/${encodeURIComponent(platform)}/cancel`, { method: 'POST', body: {} });
            } catch {
              // ignore
            }
            closeDlg();
            renderRoute();
          },
        })
      );
      return;
    }

    if (mode === 'open' || mode === 'verifying') {
      const countdownEl = el('div', { class: 'qr-countdown', id: 'qr-countdown-val', text: fmtCountdown(localRemaining) });
      const openHint =
        currentSession?.hint ||
        '已在 Mac Mini 的 ego-lite 浏览器中打开平台标签页，请按页面提示扫码并确认。';
      bodyEl.appendChild(
        el('p', {
          text: mode === 'verifying' ? '正在验证登录态，请稍候…' : openHint,
        })
      );
      if (currentSession?.fallback_used) {
        bodyEl.appendChild(
          el('p', { class: 'muted' }, [
            '当前正使用备用登录通道，优先使用 ego-lite 复用登录态更方便：',
            el('a', {
              href: currentSession.download_url || getEgoLiteDownloadUrl(),
              target: '_blank',
              rel: 'noopener noreferrer',
              text: '下载 ego-lite ↗',
            }),
          ])
        );
      }
      bodyEl.appendChild(countdownEl);
      if (extraText) {
        bodyEl.appendChild(el('p', { class: 'text-danger', text: extraText }));
      }
      footEl.appendChild(
        el('button', {
          class: 'btn btn-sm',
          type: 'button',
          text: '取消',
          disabled: mode === 'verifying',
          onClick: async () => {
            try {
              await apiFetch(`/api/ops/login/${encodeURIComponent(platform)}/cancel`, { method: 'POST', body: {} });
            } catch {
              // ignore
            }
            closeDlg();
            await refreshFaults({ force: true });
            renderRoute();
          },
        })
      );
      footEl.appendChild(
        el('button', {
          class: 'btn btn-sm pri',
          type: 'button',
          text: mode === 'verifying' ? '正在验证…' : '我已扫码，验证登录',
          disabled: mode === 'verifying',
          onClick: async () => {
            renderState('verifying');
            try {
              const { data } = await apiFetch(`/api/ops/login/${encodeURIComponent(platform)}/verify`, {
                method: 'POST',
                body: {},
              });
              if (data.verified) {
                stopQrTimers();
                renderState('verified', `登录成功：${data.account_label || '已登录'}`);
                await refreshFaults({ force: true });
              } else {
                renderState('open', describeCodeZh(data.code || 'LOGIN_NOT_DETECTED'));
              }
            } catch (err) {
              if (err.code === 'LOGIN_SESSION_EXPIRED') {
                stopQrTimers();
                renderState('expired');
              } else {
                renderState('open', err.message || '验证失败，请重试');
              }
            }
          },
        })
      );
      return;
    }

    if (mode === 'verified') {
      bodyEl.appendChild(el('p', { text: extraText || '登录态已生效，临时标签页已自动关闭。' }));
      footEl.appendChild(
        el('button', {
          class: 'btn btn-sm pri',
          type: 'button',
          text: '完成',
          onClick: () => {
            closeDlg();
            renderRoute();
          },
        })
      );
      return;
    }

    if (mode === 'expired') {
      bodyEl.appendChild(el('p', { text: 'ego-lite 登录标签页已超时自动关闭，请重新点击「复用 ego-lite 登录」。' }));
      footEl.appendChild(
        el('button', {
          class: 'btn btn-sm',
          type: 'button',
          text: '关闭',
          onClick: () => {
            closeDlg();
            renderRoute();
          },
        })
      );
      return;
    }

    bodyEl.appendChild(el('p', { class: 'text-danger', text: extraText || '操作失败，请稍后重试。' }));
    footEl.appendChild(el('button', { class: 'btn btn-sm', type: 'button', text: '关闭', onClick: closeDlg }));
  };

  const startPolling = () => {
    stopQrTimers();
    qrTickTimer = setInterval(() => {
      localRemaining = Math.max(0, localRemaining - 1);
      const cd = document.getElementById('qr-countdown-val');
      if (cd) cd.textContent = fmtCountdown(localRemaining);
      if (localRemaining <= 0) {
        stopQrTimers();
        renderState('expired');
      }
    }, 1000);
    qrPollTimer = setInterval(async () => {
      try {
        const { data } = await apiFetch(`/api/ops/login/${encodeURIComponent(platform)}/status`);
        if (data.state === 'open') {
          localRemaining = Number(data.remaining_sec ?? localRemaining);
          const cd = document.getElementById('qr-countdown-val');
          if (cd) cd.textContent = fmtCountdown(localRemaining);
        } else if (data.state === 'verified') {
          stopQrTimers();
          renderState('verified', `登录成功：${data.account_label || '已登录'}`);
          await refreshFaults({ force: true });
        } else if (data.state === 'expired') {
          stopQrTimers();
          renderState('expired');
        } else if (data.state === 'closed' || data.state === 'failed') {
          stopQrTimers();
          renderState('failed', describeCodeZh(data.reason || 'LOGIN_SESSION_EXPIRED'));
        }
      } catch {
        // tolerate transient poll failure
      }
    }, 3000);
  };

  if (currentSession && ['starting', 'open', 'verifying'].includes(currentSession.state)) {
    startPolling();
    renderState(currentSession.state);
  } else {
    renderState('confirm');
  }
  openModalDialog(dlg);
}
