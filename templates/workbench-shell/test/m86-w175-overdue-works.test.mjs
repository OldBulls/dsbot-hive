import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { isOverdueWork, selectHeroWorks } from '../src/api/overview.mjs';
import { overdueDaysOfWork } from '../public/components/format.js';

import { readAllFrontendJs, readAllFrontendCss, readFrontendFile, countNonTokenBareColorLines } from './helpers/frontend-sources.mjs';
const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const APP_JS = readAllFrontendJs();
const APP_CSS = readAllFrontendCss();

function stripCssComments(text) {
  return text.replace(/\/\*[\s\S]*?\*\//g, '');
}

test('W175 逾期判定与三处提示 + 后端排序（红灯 > 逾期 > 日期升序）+ 零新增裸色', () => {
  // 1. 直接实测前端 components/format.js 的 overdueDaysOfWork（+08:00 上海时区）
  const fmtJs = readFrontendFile('components/format.js');
  assert.match(fmtJs, /export function overdueDaysOfWork\(/, 'components/format.js 必须导出 overdueDaysOfWork');
  assert.match(fmtJs, /T00:00:00\+08:00/, '逾期天数必须按 +08:00 上海时区计算');
  const od = overdueDaysOfWork;

  assert.equal(od({ status: 'idea', plan_date: '2026-12-12' }, '2026-12-14'), 2);
  assert.equal(od({ status: 'drafting', plan_date: '2026-12-13' }, '2026-12-14'), 1);
  assert.equal(od({ status: 'ready', plan_date: '2026-12-14' }, '2026-12-14'), 0, '当日未逾期');
  assert.equal(od({ status: 'scheduled', plan_date: '2026-12-15' }, '2026-12-14'), 0, '未来排期未逾期');
  assert.equal(od({ status: 'published', plan_date: '2026-12-10' }, '2026-12-14'), 0, '已上线不算逾期');
  assert.equal(od({ status: 'restricted', plan_date: '2026-12-10' }, '2026-12-14'), 0, '已受限上线不算逾期');
  assert.equal(od({ status: 'drafting', plan_date: '2026-12-10', review_archived: 1 }, '2026-12-14'), 0, '已归档不算逾期');
  assert.equal(od({ status: 'idea', plan_date: '' }, '2026-12-14'), 0);

  // 2. 后端 selectHeroWorks：W227 四档（待人工发布 > 已上线 > 选题中 > 已归档），各未发布档内 红灯 > 逾期 > 日期升序
  assert.equal(isOverdueWork({ status: 'idea', plan_date: '2026-12-12', review_archived: 0 }, '2026-12-14'), true);
  assert.equal(isOverdueWork({ status: 'published', plan_date: '2026-12-10', review_archived: 0 }, '2026-12-14'), false);

  const heroSorted = selectHeroWorks(
    [
      { id: 'future_ok', status: 'ready', compliance_level: 'green', plan_date: '2026-12-16', updated_at: 500, review_archived: 0 },
      { id: 'overdue_ready_1', status: 'awaiting_publish', compliance_level: 'green', plan_date: '2026-12-13', updated_at: 300, review_archived: 0 },
      { id: 'overdue_ready_2', status: 'ready', compliance_level: 'green', plan_date: '2026-12-12', updated_at: 200, review_archived: 0 },
      { id: 'red_future', status: 'ready', compliance_level: 'red', plan_date: '2026-12-20', updated_at: 100, review_archived: 0 },
      { id: 'red_overdue', status: 'ready', compliance_level: 'red', plan_date: '2026-12-12', updated_at: 50, review_archived: 0 },
      { id: 'idea_today', status: 'idea', compliance_level: 'green', plan_date: '2026-12-14', updated_at: 999, review_archived: 0 },
      { id: 'idea_overdue', status: 'idea', compliance_level: 'green', plan_date: '2026-12-11', updated_at: 999, review_archived: 0 },
    ],
    6,
    '2026-12-14'
  );
  assert.deepEqual(
    heroSorted.map((w) => w.id),
    ['red_overdue', 'red_future', 'overdue_ready_2', 'overdue_ready_1', 'future_ok', 'idea_today'],
    '待人工发布档内部必须为：红灯(逾期优先) > 逾期(按日期升序) > 其余待发(按日期升序)，且今日选题排在待人工发布之后、往日过期选题不进今日 Hero'
  );

  // 3. Hero 胶囊与标签、作品墙、排期页、待推进事项全部接入
  assert.ok(APP_JS.includes(' · 逾期${od}天'), 'Hero 切换胶囊应附逾期天数后缀');
  assert.ok(APP_JS.includes("class: 'chip chip-red', text: `逾期 ${overdueDaysOfWork(cur, todayStr)} 天`"), 'Hero 标签区应展示红色逾期 chip');
  assert.ok(APP_JS.includes("class: 'chip chip-red poster-overdue-chip'"), '作品墙卡片 .poster-mt 应展示红色逾期 chip');
  assert.ok(APP_JS.includes("class: 'chip chip-red cal-overdue-chip'"), '排期页逾期行应展示红色逾期 chip');
  assert.ok(APP_JS.includes("isOverdue ? 'is-overdue' : ''"), '排期页逾期行必须使用独立 .is-overdue 语义类');

  // 待推进事项优先级：红灯待发作品 -> 逾期未发作品 -> 待人工发布作品
  const idxRed = APP_JS.indexOf("label: '红灯待发作品'");
  const idxOverdue = APP_JS.indexOf("label: '逾期未发作品'");
  const idxAwaiting = APP_JS.indexOf("label: '待人工发布作品'");
  assert.ok(idxRed > 0 && idxOverdue > idxRed && idxAwaiting > idxOverdue, '待推进事项中逾期未发作品必须排在红灯之后、待发之前');
  assert.ok(APP_JS.includes("#/works?overdue=1"), '逾期卡点应跳转 #/works?overdue=1');

  // 4. CSS 独立 .cal-row.is-overdue 使用 --crit-bg / --crit-bd 且零新增裸色
  const css = stripCssComments(APP_CSS);
  const odCss = css.match(/\.cal-row\.is-overdue\s*\{([^}]*)\}/);
  assert.ok(odCss, '应存在 .cal-row.is-overdue 样式规则');
  assert.match(odCss[1], /background:\s*var\(--crit-bg\);/);
  assert.match(odCss[1], /border:\s*1px solid var\(--crit-bd\);/);

  // tokens.css 允许定义令牌，其他文件复用变量（除 tokens.css 外裸色值行数 <= 17）
  const bareCount = countNonTokenBareColorLines();
  assert.ok(bareCount <= 17, `除 tokens.css 外裸色值行数不得超过 17（实际 ${bareCount}）`);
});
