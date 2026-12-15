import fs from 'node:fs';
import { nowMs, parseShanghaiDateTime } from '../lib/time.mjs';
import { WbError } from '../http/errors.mjs';
import { resolveQaTableName, resolveQaWorkCol } from '../lib/rules-loader.mjs';

export function computeBlueOceanScore(views, answers) {
  const r = views / Math.max(answers, 1);
  const s =
    70 * Math.min(1, Math.log10(1 + r) / Math.log10(5001)) +
    20 * Math.min(1, Math.log10(1 + views) / Math.log10(100001)) +
    10 * (answers <= 5 ? 1 : 0);
  return Math.round(s * 10) / 10;
}

function mapQuestionStatus(raw) {
  const s = String(raw || '').replace(/\*\*/g, '').trim();
  if (s.includes('已发布') || s.includes('已答')) return 'answered';
  if (s.includes('草稿就绪')) return 'draft_ready';
  if (s.startsWith('待写')) return 'todo';
  return 'todo';
}

export function importQuestionPool(db, cfg, { sourcePath = cfg.sources.question_pool, dryRun = false } = {}) {
  if (!fs.existsSync(sourcePath)) {
    throw new WbError('NOT_FOUND', 404, `Question pool not found: ${sourcePath}`);
  }
  const text = fs.readFileSync(sourcePath, 'utf8');
  const lines = text.split('\n');

  let checkedAt = nowMs();
  const chkM = /最近一次巡检[：:]\s*\*?\*?(\d{4}-\d{2}-\d{2})\s+(\d{1,2}:\d{2})/.exec(text);
  if (chkM) {
    const parsed = parseShanghaiDateTime(chkM[1], chkM[2]);
    if (parsed !== null) checkedAt = parsed;
  }

  let currentPool = 'main';
  let currentRound = 1;
  let skipSection = false;
  const report = { main: 0, backup: 0, skipped: [] };
  const now = nowMs();

  let i = 0;
  while (i < lines.length) {
    const line = lines[i].trim();
    if (line.startsWith('## ')) {
      skipSection = line.includes('明确不碰') || line.includes('明确不写') || line.includes('现有回答盘点');
      const rm = /第\s*(\d+)\s*轮/.exec(line);
      if (rm) {
        currentPool = 'main';
        currentRound = Number(rm[1]);
      }
      i += 1;
      continue;
    }
    if (line.startsWith('### ')) {
      skipSection = line.includes('明确不碰') || line.includes('明确不写');
      if (line.includes('候补池')) currentPool = 'backup';
      i += 1;
      continue;
    }

    if (!skipSection && line.startsWith('|') && i + 1 < lines.length && /^\|\s*[-:]+/.test(lines[i + 1].trim())) {
      const headers = line
        .slice(1, line.endsWith('|') ? -1 : undefined)
        .split('|')
        .map((c) => c.trim());
      const titleIdx = headers.findIndex((h) => h === '问题标题');
      const urlIdx = headers.findIndex((h) => h === '链接');
      const statsIdx = headers.findIndex((h) => h.includes('关注者') && h.includes('浏览'));

      if (titleIdx >= 0 && urlIdx >= 0 && statsIdx >= 0) {
        const kwIdx = headers.findIndex((h) => h === '关键词');
        const lineIdx = headers.findIndex((h) => h.includes('变现线'));
        const linksIdx = headers.findIndex((h) => h.includes('内链'));
        const statusIdx = headers.findIndex((h) => h === '状态');

        i += 2;
        while (i < lines.length && lines[i].trim().startsWith('|')) {
          const rowLine = lines[i].trim();
          const cells = rowLine
            .slice(1, rowLine.endsWith('|') ? -1 : undefined)
            .split('|')
            .map((c) => c.trim());

          const title = cells[titleIdx] || '';
          const url = cells[urlIdx] || '';
          const statsRaw = cells[statsIdx] || '';
          const qm = /question\/(\d+)/.exec(url);
          const nums = statsRaw
            .replace(/,/g, '')
            .split('/')
            .map((s) => Number(s.trim()));

          if (!qm || nums.length !== 3 || nums.some((n) => !Number.isFinite(n) || n < 0)) {
            report.skipped.push({ title, reason: 'invalid question_id or stats' });
            i += 1;
            continue;
          }

          const qid = qm[1];
          const [followers, views, answers] = nums;
          const ratio = views / Math.max(answers, 1);
          const score = computeBlueOceanScore(views, answers);
          const keyword = kwIdx >= 0 ? cells[kwIdx] || '' : '';
          const lineRaw = lineIdx >= 0 ? cells[lineIdx] || '' : '';
          const plannedLinksRaw = linksIdx >= 0 ? cells[linksIdx] || '' : '';
          const statusRaw = statusIdx >= 0 ? cells[statusIdx] || '' : '';
          let status = mapQuestionStatus(statusRaw);

          const qaCol = resolveQaWorkCol(db);
          const qaTable = resolveQaTableName(db);
          const linkedWork = db
            .prepare(`SELECT id, status FROM works WHERE ${qaCol} = ? LIMIT 1`)
            .get(qid);
          const answerWorkId = linkedWork ? String(linkedWork.id) : null;
          if (linkedWork && linkedWork.status === 'published') status = 'answered';

          if (!dryRun) {
            db.prepare(
              `INSERT INTO ${qaTable}(
                question_id, title, url, keyword, followers, views, answers, ratio,
                blue_ocean_score, line_raw, planned_links_raw, pool, round, status, status_raw,
                answer_work_id, checked_at, created_at, updated_at
              ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
              ON CONFLICT(question_id) DO UPDATE SET
                title=excluded.title, url=excluded.url, keyword=excluded.keyword,
                followers=excluded.followers, views=excluded.views, answers=excluded.answers,
                ratio=excluded.ratio, blue_ocean_score=excluded.blue_ocean_score,
                line_raw=excluded.line_raw, planned_links_raw=excluded.planned_links_raw,
                pool=excluded.pool, round=excluded.round, status=excluded.status,
                status_raw=excluded.status_raw,
                answer_work_id=COALESCE(excluded.answer_work_id, ${qaTable}.answer_work_id),
                checked_at=excluded.checked_at, updated_at=excluded.updated_at`
            ).run(
              qid,
              title,
              url,
              keyword,
              followers,
              views,
              answers,
              ratio,
              score,
              lineRaw,
              plannedLinksRaw,
              currentPool,
              currentRound,
              status,
              statusRaw,
              answerWorkId,
              checkedAt,
              now,
              now
            );
          }

          if (currentPool === 'main') report.main += 1;
          else report.backup += 1;
          i += 1;
        }
        continue;
      }
    }
    i += 1;
  }

  return report;
}
