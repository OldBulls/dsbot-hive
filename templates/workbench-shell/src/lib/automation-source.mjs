/**
 * 自动化的默认数据源（通用层）
 *
 * 母版用一张中性的 automation_items 表当示例数据源；接入自己的业务表时，
 * 只要实现同样的几个方法并传给 AutomationEngine，机制部分一行都不用改：
 *   listPublished()             → [{ id, title, platform, publishedAt, complianceLevel, observeState, archived, ... }]
 *   latestMetrics(itemId)       → { hasData, views, likes, comments, favorites, shares }
 *   readSamples(itemId)         → [{ stage, sampledAt, hasData, views, likes, comments, favorites, shares }]
 *   writeSample({...})          → void
 *   downgradeYellow(itemId, at) → void
 */
import { nowMs } from './time.mjs';

export class TableAutomationSource {
  constructor(db) {
    this.db = db;
  }

  listPublished() {
    const rows = this.db
      .prepare(
        `SELECT id, title, platform, published_at, compliance_level, observe_state, archived, url, copy_path, cover_path
           FROM automation_items
          WHERE archived = 0
          ORDER BY published_at ASC`
      )
      .all();
    return rows.map((r) => ({
      id: String(r.id),
      title: String(r.title || ''),
      platform: String(r.platform || ''),
      publishedAt: Number(r.published_at),
      complianceLevel: String(r.compliance_level || 'green'),
      observeState: String(r.observe_state || ''),
      archived: Boolean(r.archived),
      url: String(r.url || ''),
      copyPath: String(r.copy_path || ''),
      coverPath: String(r.cover_path || ''),
    }));
  }

  /** 母版没有指标表：默认返回「无数据」；接业务时用你自己的指标表覆盖这里。 */
  latestMetrics() {
    return { hasData: false, views: null, likes: null, comments: null, favorites: null, shares: null };
  }

  readSamples(itemId) {
    const rows = this.db
      .prepare(
        `SELECT stage, sampled_at, has_data, views, likes, comments, favorites, shares
           FROM automation_samples
          WHERE item_id = ?
          ORDER BY sampled_at ASC`
      )
      .all(itemId);
    return rows.map((r) => ({
      stage: String(r.stage),
      sampledAt: Number(r.sampled_at),
      hasData: Boolean(r.has_data),
      views: r.views === null ? null : Number(r.views),
      likes: r.likes === null ? null : Number(r.likes),
      comments: r.comments === null ? null : Number(r.comments),
      favorites: r.favorites === null ? null : Number(r.favorites),
      shares: r.shares === null ? null : Number(r.shares),
    }));
  }

  writeSample({ itemId, stage, sampledAt, metrics, note = '' }) {
    const m = metrics || {};
    this.db
      .prepare(
        `INSERT INTO automation_samples(item_id, stage, sampled_at, views, likes, comments, favorites, shares, has_data, note, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(item_id, stage) DO UPDATE SET
           sampled_at = excluded.sampled_at,
           views = excluded.views,
           likes = excluded.likes,
           comments = excluded.comments,
           favorites = excluded.favorites,
           shares = excluded.shares,
           has_data = excluded.has_data,
           note = excluded.note,
           created_at = excluded.created_at`
      )
      .run(
        itemId,
        stage,
        sampledAt,
        m.views ?? null,
        m.likes ?? null,
        m.comments ?? null,
        m.favorites ?? null,
        m.shares ?? null,
        m.hasData ? 1 : 0,
        String(note || ''),
        nowMs()
      );
  }

  downgradeYellow(itemId, at = nowMs()) {
    this.db
      .prepare("UPDATE automation_items SET observe_state = 'observed', updated_at = ? WHERE id = ?")
      .run(at, itemId);
  }
}
