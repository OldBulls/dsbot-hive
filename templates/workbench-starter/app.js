/* 通用工作台骨架 · 零外部依赖
   要点：状态一律映射成中文；模块清单缺失时优雅降级，不报错不白屏。 */

(function () {
  'use strict';

  /* 后端枚举 → 中文标签（页面绝不裸露英文状态值） */
  var STATUS_TEXT = {
    ok: '正常',
    pending: '待处理',
    running: '进行中',
    done: '已完成',
    paused: '已暂停',
    fail: '失败',
    idle: '暂无'
  };

  /* 4 个固定通用底座：任何项目都保留，不随业务增删 */
  var BASE_VIEWS = ['overview', 'knowledge', 'team', 'ops'];

  var tabsTrack = document.getElementById('tabsTrack');
  var tabs = Array.prototype.slice.call(document.querySelectorAll('.tab'));

  function statusLabel(code) {
    return STATUS_TEXT[code] || STATUS_TEXT.idle;
  }

  /* ---------- 标签切换 ---------- */
  function activate(view) {
    tabs.forEach(function (tab) {
      var on = tab.getAttribute('data-view') === view;
      tab.classList.toggle('is-active', on);
      tab.setAttribute('aria-selected', on ? 'true' : 'false');
      if (on && tabsTrack) {
        /* 移动端横滑：把选中的标签平滑滚进可视区 */
        var left = tab.offsetLeft - 16;
        if (typeof tabsTrack.scrollTo === 'function') {
          tabsTrack.scrollTo({ left: left, behavior: 'smooth' });
        }
      }
    });

    Array.prototype.forEach.call(document.querySelectorAll('.panel'), function (panel) {
      var on = panel.id === 'panel-' + view;
      panel.classList.toggle('is-active', on);
      panel.setAttribute('aria-hidden', on ? 'false' : 'true');
    });

    if (history.replaceState) {
      history.replaceState(null, '', '#' + view);
    }
  }

  tabs.forEach(function (tab) {
    tab.addEventListener('click', function () {
      activate(tab.getAttribute('data-view'));
    });
  });

  /* 键盘左右键在标签间移动 */
  if (tabsTrack) {
    tabsTrack.addEventListener('keydown', function (event) {
      if (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft') return;
      var index = tabs.indexOf(document.activeElement);
      if (index < 0) return;
      event.preventDefault();
      var next = event.key === 'ArrowRight'
        ? (index + 1) % tabs.length
        : (index - 1 + tabs.length) % tabs.length;
      tabs[next].focus();
    });
  }

  /* ---------- 计数卡 ---------- */
  function paintCounts(counts) {
    Object.keys(counts).forEach(function (key) {
      var node = document.querySelector('[data-count="' + key + '"]');
      if (node) node.textContent = String(counts[key]);
    });
  }

  /* ---------- 业务模块热插拔 ---------- */
  function renderModules(list) {
    var grid = document.getElementById('moduleGrid');
    if (!grid) return;
    grid.textContent = '';

    if (!list || !list.length) {
      var empty = document.createElement('p');
      empty.className = 'hint';
      empty.textContent = '还没有业务模块。建群后会自动出现在这里，删群后自动归档。';
      grid.appendChild(empty);
      return;
    }

    list.forEach(function (mod) {
      var card = document.createElement('article');
      card.className = 'module';

      var badge = document.createElement('span');
      var code = STATUS_TEXT[mod.status] ? mod.status : 'idle';
      badge.className = 'status status-' + code;
      badge.textContent = statusLabel(code);

      var title = document.createElement('h2');
      title.className = 'module-title';
      title.textContent = mod.name || '未命名模块';

      var desc = document.createElement('p');
      desc.className = 'module-desc';
      desc.textContent = mod.summary || '暂无说明';

      card.appendChild(badge);
      card.appendChild(title);
      card.appendChild(desc);
      grid.appendChild(card);
    });
  }

  /* 读取 .workbench/modules/*.json；文件不存在就安静降级 */
  function loadModules() {
    if (typeof fetch !== 'function') {
      renderModules([]);
      return;
    }
    fetch('.workbench/modules/index.json', { cache: 'no-store' })
      .then(function (res) {
        if (!res.ok) throw new Error('模块清单不存在');
        return res.json();
      })
      .then(function (data) {
        renderModules(Array.isArray(data) ? data : data.modules);
      })
      .catch(function () {
        renderModules([]);
      });
  }

  /* ---------- 搜索表单（占位，接上接口再替换） ---------- */
  var form = document.getElementById('searchForm');
  if (form) {
    form.addEventListener('submit', function (event) {
      event.preventDefault();
      var input = form.querySelector('input[name="q"]');
      var hint = document.getElementById('searchHint');
      var word = input ? input.value.trim() : '';
      if (hint) {
        hint.textContent = word
          ? '已收到关键词「' + word + '」，搜索接口接上后在这里显示结果。'
          : '请先输入关键词。';
      }
    });
  }

  /* ---------- 启动 ---------- */
  var initial = (location.hash || '').replace('#', '');
  if (BASE_VIEWS.indexOf(initial) === -1 && initial !== 'biz') initial = 'overview';
  activate(initial);

  paintCounts({ pending: 0, running: 0, done: 0 });
  loadModules();

  /* 后台静默同步：页面可见时每 30 秒重读一次模块清单 */
  if (typeof document.hidden !== 'undefined') {
    setInterval(function () {
      if (!document.hidden) loadModules();
    }, 30000);
  }

  window.workbench = { statusLabel: statusLabel, renderModules: renderModules };
})();
