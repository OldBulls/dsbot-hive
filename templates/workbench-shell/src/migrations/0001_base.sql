-- ============ 通用底座基础表（无业务字段） ============

CREATE TABLE schema_migrations (
  version    INTEGER PRIMARY KEY,
  name       TEXT NOT NULL,
  checksum   TEXT NOT NULL,
  applied_at INTEGER NOT NULL
);

-- 会话：只存 sid 的 sha256，泄露库也拿不到可用 Cookie
CREATE TABLE sessions (
  sid_sha256   TEXT PRIMARY KEY,
  role         TEXT NOT NULL CHECK (role IN ('admin','readonly')),
  csrf_token   TEXT NOT NULL,
  created_at   INTEGER NOT NULL,
  expires_at   INTEGER NOT NULL,
  last_seen_at INTEGER NOT NULL
);
CREATE INDEX idx_sessions_exp ON sessions(expires_at);

-- 一次性登录票据：短时效、只能用一次，可安全放进 URL
CREATE TABLE login_tickets (
  ticket_sha256 TEXT PRIMARY KEY,
  role          TEXT NOT NULL CHECK (role IN ('admin','readonly')),
  created_at    INTEGER NOT NULL,
  expires_at    INTEGER NOT NULL,
  used_at       INTEGER,
  CHECK (expires_at - created_at BETWEEN 1000 AND 300000)
);
CREATE INDEX idx_login_tickets_exp ON login_tickets(expires_at);

-- 幂等键：同一个 Idempotency-Key 重放直接返回上次结果，避免重复写入
CREATE TABLE idempotency_keys (
  scope          TEXT NOT NULL,
  key            TEXT NOT NULL,
  request_sha256 TEXT NOT NULL,
  status_code    INTEGER NOT NULL,
  response_json  TEXT NOT NULL,
  created_at     INTEGER NOT NULL,
  expires_at     INTEGER NOT NULL,
  PRIMARY KEY (scope, key)
) WITHOUT ROWID;
CREATE INDEX idx_idempotency_exp ON idempotency_keys(expires_at);

-- 审计：谁在什么时候做了什么，密钥类字段写入前已被丢弃
CREATE TABLE audit_logs (
  id          INTEGER PRIMARY KEY,
  ts          INTEGER NOT NULL,
  trace_id    TEXT NOT NULL,
  actor_role  TEXT NOT NULL CHECK (actor_role IN ('admin','readonly','bot','system','anonymous')),
  actor_label TEXT NOT NULL,
  action      TEXT NOT NULL,
  target_type TEXT,
  target_id   TEXT,
  result      TEXT NOT NULL CHECK (result IN ('ok','denied','error')),
  code        TEXT,
  detail_json TEXT NOT NULL DEFAULT '{}' CHECK (json_valid(detail_json))
);
CREATE INDEX idx_audit_ts ON audit_logs(ts DESC);

-- 运维动作：长操作的可视化进度条数据源
CREATE TABLE ops_actions (
  action_id   TEXT PRIMARY KEY,
  action      TEXT NOT NULL,
  label_zh    TEXT NOT NULL,
  platform    TEXT,
  target_id   TEXT,
  started_at  INTEGER NOT NULL,
  finished_at INTEGER,
  ok          INTEGER,
  message_zh  TEXT NOT NULL,
  trace_id    TEXT NOT NULL DEFAULT ''
);
CREATE INDEX idx_ops_actions_started ON ops_actions(started_at DESC);

-- 通用键值配置：巡检时间、开关、上次运行槽位等少量状态放这里，不建一堆单列表
CREATE TABLE workbench_kv (
  key        TEXT PRIMARY KEY,
  value_json TEXT NOT NULL CHECK (json_valid(value_json)),
  updated_at INTEGER NOT NULL
);
