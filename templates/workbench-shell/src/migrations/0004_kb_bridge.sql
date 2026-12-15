-- ============ 知识库异步发件箱与选题忽略标记 ============
CREATE TABLE kb_outbox (
  id           INTEGER PRIMARY KEY,
  work_id      TEXT NOT NULL REFERENCES works(id) ON DELETE CASCADE,
  op           TEXT NOT NULL CHECK (op IN ('workflow_patch','retro_ingest')),
  payload_json TEXT NOT NULL CHECK (json_valid(payload_json)),
  idem_key     TEXT NOT NULL UNIQUE,
  state        TEXT NOT NULL DEFAULT 'pending' CHECK (state IN ('pending','done','failed')),
  attempts     INTEGER NOT NULL DEFAULT 0,
  next_try_at  INTEGER NOT NULL,
  last_error   TEXT,
  created_at   INTEGER NOT NULL,
  updated_at   INTEGER NOT NULL
);
CREATE INDEX idx_outbox_due ON kb_outbox(state, next_try_at);

CREATE TABLE inspiration_marks (
  doc_id      TEXT PRIMARY KEY,
  mark        TEXT NOT NULL CHECK (mark IN ('ignored')),
  created_by  TEXT NOT NULL,
  created_at  INTEGER NOT NULL
);
