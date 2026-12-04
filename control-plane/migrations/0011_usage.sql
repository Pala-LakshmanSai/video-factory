-- Who makes what (owner, 2026-12-05): every job records who started it and a short brief; every Kie.ai call made
-- through the factory's proxy (VA machines hold no Kie key) is logged with who, when, model and project folder.
ALTER TABLE jobs ADD COLUMN created_by TEXT;
ALTER TABLE jobs ADD COLUMN brief TEXT;
CREATE TABLE kie_calls (
  id INTEGER PRIMARY KEY,
  at INTEGER NOT NULL,
  by TEXT NOT NULL,
  path TEXT NOT NULL,
  model TEXT,
  task_id TEXT,
  project TEXT,
  prompt TEXT,
  status INTEGER
);
CREATE INDEX kie_calls_at ON kie_calls (at);
