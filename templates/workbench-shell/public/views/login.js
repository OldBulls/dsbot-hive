/**
 * 登录视图（views/login.js）
 */
import { el } from '../components/dom.js';
import { showToast } from '../components/toast.js';
import { formatActionErrorZh } from '../components/format.js';
import { state, withBusyButton, apiFetch, refreshFaults, renderRoute } from '../components/api.js';

export function renderLogin(root) {
  const input = el('input', {
    id: 'login-key',
    type: 'password',
    placeholder: '粘贴管理员密钥或只读密钥',
    autocomplete: 'current-password',
  });
  const errBox = el('div', { class: 'text-danger mt-8' });
  const loginBtn = el('button', { class: 'btn btn-coral', type: 'submit', text: '进入工作台' });
  const form = el(
    'form',
    {
      onSubmit: (e) => {
        e.preventDefault();
        errBox.textContent = '';
        const key = input.value.trim();
        if (!key) {
          errBox.textContent = '请输入访问密钥';
          return;
        }
        withBusyButton(loginBtn, '登录中…', async () => {
          try {
            const { data } = await apiFetch('/api/auth/login', { method: 'POST', body: { key } });
            state.role = data.role;
            state.csrfToken = data.csrf_token;
            showToast(data.role === 'admin' ? '已按管理员身份登录' : '已按只读身份登录');
            await refreshFaults({ force: true });
            location.hash = '#/overview';
            renderRoute();
          } catch (err) {
            errBox.textContent = formatActionErrorZh('登录', err);
          }
        });
      },
    },
    [
      el('div', { class: 'mb-12' }, [el('label', { for: 'login-key', class: 'muted', text: '本地访问密钥' }), input]),
      loginBtn,
      errBox,
    ]
  );

  const loginBrand = state.publicConfig?.brand || {};
  const loginHost = state.publicConfig?.listen?.host || location.hostname || '127.0.0.1';
  const loginPort = state.publicConfig?.listen?.port || location.port || '';
  const loginAddr = loginPort ? `${loginHost}:${loginPort}` : loginHost;

  root.appendChild(
    el('div', { class: 'login-wrap' }, [
      el('div', { class: 'panel login-card' }, [
        el('div', { class: 'px-hero-trim', 'aria-hidden': 'true' }),
        el('div', { class: 'flex-row mb-12' }, [
          el('span', { class: 'logo-dot', text: String(loginBrand.iconText || '工') }),
          el('div', null, [
            el('div', { class: 'logo', text: String(loginBrand.name || '我的工作台') }),
            el('div', { class: 'muted', text: `仅限 ${loginAddr} 本地访问` }),
          ]),
        ]),
        el('p', {
          class: 'muted mb-12',
          text: '推荐在终端生成 5 分钟一次性登录链接直达，也可在此输入本地访问密钥。',
        }),
        form,
      ]),
    ])
  );
}
