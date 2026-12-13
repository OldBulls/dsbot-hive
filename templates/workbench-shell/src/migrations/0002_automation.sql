-- ============ 上线后自动化（通用层，只加不删） ============

-- 待追踪的内容条目：母版只存「发布时间 + 合规等级 + 字段」，业务明细放 payload_json
CREATE TABLE IF NOT EXISTS automation_items (
  id               TEXT PRIMARY KEY,
  title            TEXT NOT NULL,
  platform         TEXT NOT NULL DEFAULT '',
  published_at     INTEGER NOT NULL,
  compliance_level TEXT NOT NULL DEFAULT 'green' CHECK (compliance_level IN ('unchecked','green','yellow','red')),
  observe_state    TEXT NOT NULL DEFAULT '',
  archived         INTEGER NOT NULL DEFAULT 0 CHECK (archived IN (0, 1)),
  url              TEXT NOT NULL DEFAULT '',
  copy_path        TEXT NOT NULL DEFAULT '',
  cover_path       TEXT NOT NULL DEFAULT '',
  payload_json     TEXT NOT NULL DEFAULT '{}' CHECK (json_valid(payload_json)),
  created_at       INTEGER NOT NULL,
  updated_at       INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_automation_items_published ON automation_items(published_at DESC);
CREATE INDEX IF NOT EXISTS idx_automation_items_level ON automation_items(compliance_level, observe_state);

-- 里程碑取样：同一 (item_id, stage) 只留一条，天然幂等
CREATE TABLE IF NOT EXISTS automation_samples (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  item_id    TEXT NOT NULL REFERENCES automation_items(id) ON DELETE CASCADE,
  stage      TEXT NOT NULL,
  sampled_at INTEGER NOT NULL,
  views      INTEGER,
  likes      INTEGER,
  comments   INTEGER,
  favorites  INTEGER,
  shares     INTEGER,
  has_data   INTEGER NOT NULL DEFAULT 0 CHECK (has_data IN (0, 1)),
  note       TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL,
  UNIQUE (item_id, stage)
);
CREATE INDEX IF NOT EXISTS idx_automation_samples_item ON automation_samples(item_id);

-- 幂等标记：主键就是幂等键（条目 + 阶段），重启/双跑都不会重复执行
CREATE TABLE IF NOT EXISTS automation_marks (
  item_id     TEXT NOT NULL REFERENCES automation_items(id) ON DELETE CASCADE,
  stage       TEXT NOT NULL,
  status      TEXT NOT NULL CHECK (status IN ('done','failed','skipped_stale')),
  detail_json TEXT NOT NULL DEFAULT '{}' CHECK (json_valid(detail_json)),
  updated_at  INTEGER NOT NULL,
  PRIMARY KEY (item_id, stage)
);
CREATE INDEX IF NOT EXISTS idx_automation_marks_status ON automation_marks(status);
