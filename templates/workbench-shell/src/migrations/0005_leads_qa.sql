-- ============ 高意向线索（平台枚举由配置层校验） ============
CREATE TABLE leads (
  id               TEXT PRIMARY KEY,
  ext_key          TEXT NOT NULL UNIQUE,
  work_id          TEXT REFERENCES works(id) ON DELETE SET NULL,
  platform         TEXT NOT NULL CHECK (length(trim(platform)) > 0),
  kind             TEXT NOT NULL CHECK (kind IN ('comment','dm','mention')),
  author_display   TEXT NOT NULL CHECK (length(author_display) <= 64),
  content          TEXT NOT NULL CHECK (length(content) BETWEEN 1 AND 2000),
  intent           TEXT NOT NULL CHECK (intent IN ('traffic_cost','anti_piracy','ai_reading','keyword','other')),
  intent_score     INTEGER NOT NULL CHECK (intent_score BETWEEN 0 AND 100),
  suggested_reply  TEXT NOT NULL CHECK (length(suggested_reply) BETWEEN 1 AND 500),
  reply_lint_json  TEXT NOT NULL DEFAULT '{}' CHECK (json_valid(reply_lint_json)),
  reply_ok         INTEGER NOT NULL DEFAULT 0 CHECK (reply_ok IN (0,1)),
  status           TEXT NOT NULL DEFAULT 'new' CHECK (status IN ('new','copied','replied','converted','ignored','escalated')),
  captured_at      INTEGER NOT NULL,
  created_by       TEXT NOT NULL,
  created_at       INTEGER NOT NULL,
  updated_at       INTEGER NOT NULL
);
CREATE INDEX idx_leads_status ON leads(status, intent_score DESC, captured_at DESC);

-- ============ 问答机会池（表名中性化为 qa_questions，零平台硬编码） ============
CREATE TABLE qa_questions (
  question_id        TEXT PRIMARY KEY CHECK (question_id NOT GLOB '*[^0-9]*' AND length(question_id) BETWEEN 6 AND 25),
  title              TEXT NOT NULL,
  url                TEXT NOT NULL CHECK (url GLOB 'https://*'),
  keyword            TEXT NOT NULL DEFAULT '',
  followers          INTEGER NOT NULL CHECK (followers >= 0),
  views              INTEGER NOT NULL CHECK (views >= 0),
  answers            INTEGER NOT NULL CHECK (answers >= 0),
  ratio              REAL NOT NULL,
  blue_ocean_score   REAL NOT NULL CHECK (blue_ocean_score BETWEEN 0 AND 100),
  line_raw           TEXT NOT NULL DEFAULT '',
  planned_links_raw  TEXT NOT NULL DEFAULT '',
  pool               TEXT NOT NULL CHECK (pool IN ('main','backup')),
  round              INTEGER NOT NULL DEFAULT 1,
  status             TEXT NOT NULL CHECK (status IN ('todo','drafting','draft_ready','answered','skip')),
  status_raw         TEXT NOT NULL DEFAULT '',
  answer_work_id     TEXT REFERENCES works(id) ON DELETE SET NULL,
  checked_at         INTEGER NOT NULL,
  created_at         INTEGER NOT NULL,
  updated_at         INTEGER NOT NULL
);
CREATE INDEX idx_qa_score ON qa_questions(pool, status, blue_ocean_score DESC);
