CREATE TABLE IF NOT EXISTS state (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS runs (
  scheduled_at TEXT PRIMARY KEY,
  checked_at TEXT NOT NULL,
  trigger TEXT NOT NULL,
  status TEXT NOT NULL,
  alerts_json TEXT NOT NULL,
  snapshot_json TEXT NOT NULL,
  error TEXT,
  duration_ms INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_runs_checked_at ON runs (checked_at DESC);
