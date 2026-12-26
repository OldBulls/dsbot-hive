import { sendJson, WbError } from '../http/errors.mjs';
import { addDays, isValidDateStr, todayShanghai } from '../lib/time.mjs';
import { isVisibleOnSchedule } from '../../public/components/format.js';
import { serializeWork } from './works.mjs';

export { isVisibleOnSchedule };

function weekRange(dateStr) {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  const dow = (dt.getUTCDay() + 6) % 7; // Mon=0..Sun=6
  const start = addDays(dateStr, -dow);
  const end = addDays(start, 6);
  return { start, end };
}

function monthRange(dateStr) {
  const [y, m] = dateStr.split('-').map(Number);
  const start = `${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}-01`;
  const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const end = `${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`;
  return { start, end };
}

export function handleCalendar(ctx, req, res, params, url) {
  ctx.auth.requireBrowserAuth(req);
  const view = url.searchParams.get('view') || 'week';
  if (!['day', 'week', 'month'].includes(view)) {
    throw new WbError('INVALID_REQUEST', 400, 'view must be day, week, or month');
  }
  const date = url.searchParams.get('date') || todayShanghai();
  if (!isValidDateStr(date)) {
    throw new WbError('INVALID_REQUEST', 400, 'date must be YYYY-MM-DD');
  }

  let start = date;
  let end = date;
  if (view === 'week') {
    ({ start, end } = weekRange(date));
  } else if (view === 'month') {
    ({ start, end } = monthRange(date));
  }

  const rows = ctx.db
    .prepare(
      `SELECT * FROM works
        WHERE plan_date IS NOT NULL AND plan_date >= ? AND plan_date <= ?
          AND NOT (review_archived = 1 AND status NOT IN ('published', 'restricted'))
        ORDER BY plan_date ASC, platform ASC`
    )
    .all(start, end)
    .filter(isVisibleOnSchedule);

  const unscheduled = ctx.db
    .prepare(
      `SELECT * FROM works
        WHERE plan_date IS NULL
          AND NOT (review_archived = 1 AND status NOT IN ('published', 'restricted'))
        ORDER BY updated_at DESC LIMIT 50`
    )
    .all()
    .filter(isVisibleOnSchedule);

  sendJson(res, 200, {
    view,
    date,
    range: { start, end },
    items: rows.map(row => serializeWork(row, ctx)),
    unscheduled: unscheduled.map(row => serializeWork(row, ctx)),
  });
}
