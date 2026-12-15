-- ============ 作品（通用内容生产状态机，平台与业务线枚举由配置层校验） ============
CREATE TABLE works (
  id                     TEXT PRIMARY KEY,
  ext_key                TEXT NOT NULL UNIQUE,
  platform               TEXT NOT NULL CHECK (length(trim(platform)) > 0),
  line                   TEXT NOT NULL DEFAULT 'unknown' CHECK (length(trim(line)) > 0),
  line_raw               TEXT NOT NULL DEFAULT '',
  title                  TEXT NOT NULL CHECK (length(title) BETWEEN 1 AND 300),
  short_title            TEXT CHECK (short_title IS NULL OR length(short_title) <= 40),
  desc_text              TEXT CHECK (desc_text IS NULL OR length(desc_text) <= 5000),
  status                 TEXT NOT NULL DEFAULT 'idea' CHECK (status IN
                           ('idea','drafting','ready','awaiting_publish','scheduled','published','restricted')),
  status_raw             TEXT NOT NULL DEFAULT '',
  plan_date              TEXT NOT NULL CHECK (plan_date GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
  scheduled_at           INTEGER,
  published_at           INTEGER,
  url                    TEXT CHECK (url IS NULL OR url GLOB 'https://*'),
  platform_ref           TEXT,
  qa_question_id         TEXT,
  source_kb_doc_id       TEXT,
  kb_sync_state          TEXT NOT NULL DEFAULT 'none' CHECK (kb_sync_state IN ('none','pending','synced','failed')),
  kb_retro_job_id        TEXT,
  copy_path              TEXT,
  cover_path             TEXT,
  cover_portrait_path    TEXT,
  video_path             TEXT,
  wechat_html_path       TEXT,
  native_chapters_path   TEXT,
  chapters_key           TEXT,
  assets_json            TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(assets_json)),
  assets_unresolved_json TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(assets_unresolved_json)),
  compliance_level       TEXT NOT NULL DEFAULT 'unchecked' CHECK (compliance_level IN ('unchecked','green','yellow','red')),
  compliance_json        TEXT NOT NULL DEFAULT '{}' CHECK (json_valid(compliance_json)),
  compliance_checked_at  INTEGER,
  review_archived        INTEGER NOT NULL DEFAULT 0 CHECK (review_archived IN (0, 1)),
  review_note            TEXT NOT NULL DEFAULT '',
  review_archived_at     INTEGER,
  edit_window_state      TEXT NOT NULL DEFAULT '',
  observe_state          TEXT,
  observe_at             INTEGER,
  dispatched_at          INTEGER,
  dispatched_to          TEXT,
  notes_raw              TEXT NOT NULL DEFAULT '',
  ledger_cells_json      TEXT CHECK (ledger_cells_json IS NULL OR json_valid(ledger_cells_json)),
  imported_at            INTEGER,
  version                INTEGER NOT NULL DEFAULT 1,
  created_by             TEXT NOT NULL,
  created_at             INTEGER NOT NULL,
  updated_at             INTEGER NOT NULL,
  CHECK (status <> 'scheduled' OR scheduled_at IS NOT NULL),
  CHECK (status NOT IN ('published','restricted') OR published_at IS NOT NULL)
);
CREATE INDEX idx_works_plan            ON works(plan_date, platform);
CREATE INDEX idx_works_status          ON works(status, updated_at DESC);
CREATE UNIQUE INDEX ux_works_kb_doc    ON works(source_kb_doc_id) WHERE source_kb_doc_id IS NOT NULL;
CREATE INDEX idx_works_question        ON works(qa_question_id) WHERE qa_question_id IS NOT NULL;
CREATE INDEX idx_works_review_archived ON works(review_archived, status, compliance_level);

-- ============ 指标采样（含里程碑 24h / 72h） ============
CREATE TABLE metric_samples (
  id               INTEGER PRIMARY KEY,
  work_id          TEXT NOT NULL REFERENCES works(id) ON DELETE CASCADE,
  sampled_at       INTEGER NOT NULL,
  views            INTEGER CHECK (views IS NULL OR views >= 0),
  likes            INTEGER CHECK (likes IS NULL OR likes >= 0),
  comments         INTEGER CHECK (comments IS NULL OR comments >= 0),
  favorites        INTEGER CHECK (favorites IS NULL OR favorites >= 0),
  shares           INTEGER CHECK (shares IS NULL OR shares >= 0),
  completion_rate  REAL CHECK (completion_rate IS NULL OR completion_rate BETWEEN 0 AND 1),
  bounce_2s_rate   REAL CHECK (bounce_2s_rate IS NULL OR bounce_2s_rate BETWEEN 0 AND 1),
  extra_json       TEXT NOT NULL DEFAULT '{}' CHECK (json_valid(extra_json)),
  source           TEXT NOT NULL CHECK (source IN ('bot','import','manual','milestone24h','milestone72h')),
  created_by       TEXT NOT NULL,
  created_at       INTEGER NOT NULL,
  UNIQUE (work_id, sampled_at)
);
CREATE INDEX idx_metrics_work ON metric_samples(work_id, sampled_at);

-- ============ 平台粉丝快照（平台枚举由配置层校验） ============
CREATE TABLE platform_follower_snapshots (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  platform        TEXT NOT NULL CHECK (length(trim(platform)) > 0),
  snapshot_date   TEXT NOT NULL,
  total_followers INTEGER NOT NULL CHECK (total_followers >= 0),
  new_followers   INTEGER CHECK (new_followers IS NULL OR new_followers >= 0),
  unfollowed      INTEGER CHECK (unfollowed IS NULL OR unfollowed >= 0),
  net_change      INTEGER,
  source          TEXT NOT NULL DEFAULT 'bot',
  captured_at     INTEGER NOT NULL,
  UNIQUE(platform, snapshot_date)
);
CREATE INDEX idx_follower_snapshots_plat_date
  ON platform_follower_snapshots(platform, snapshot_date DESC);

-- ============ 状态快照（kind 由应用与适配器定义） ============
CREATE TABLE snapshots (
  kind        TEXT PRIMARY KEY CHECK (length(trim(kind)) > 0),
  json        TEXT NOT NULL CHECK (json_valid(json)),
  updated_by  TEXT NOT NULL,
  updated_at  INTEGER NOT NULL
);

-- ============ 导入执行记录 ============
CREATE TABLE import_runs (
  id          INTEGER PRIMARY KEY,
  target      TEXT NOT NULL CHECK (target IN ('ledger','questions','chapters')),
  started_at  INTEGER NOT NULL,
  finished_at INTEGER,
  ok          INTEGER CHECK (ok IS NULL OR ok IN (0,1)),
  created     INTEGER NOT NULL DEFAULT 0,
  updated     INTEGER NOT NULL DEFAULT 0,
  skipped     INTEGER NOT NULL DEFAULT 0,
  error       TEXT,
  trigger     TEXT NOT NULL CHECK (trigger IN ('ops','cli','schedule'))
);
CREATE INDEX idx_import_runs ON import_runs(target, started_at DESC);
