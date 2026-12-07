-- Speed round 2 (2026-12-07). Additive: older Workers ignore the new columns and table.
-- eta_s: seconds left in the pod's current step (chunked skill renders print VF_PROGRESS <done> <total>).
ALTER TABLE jobs ADD COLUMN eta_s INTEGER;
-- preview_json: style footage's low-res preview video {sha256, size, checks} (footage/<sha256>), shown by wait_job.
ALTER TABLE jobs ADD COLUMN preview_json TEXT;
-- warm: a `vf stage` workbench job: its pod stays for the next stage task of the same job folder until idle.
ALTER TABLE jobs ADD COLUMN warm INTEGER NOT NULL DEFAULT 0;
-- One row per `vf stage` call run on a warm workbench job. state: queued | running | done | failed | cancelled.
CREATE TABLE stage_tasks (
  id TEXT PRIMARY KEY,
  job_id TEXT NOT NULL,
  seq INTEGER NOT NULL,
  bundle TEXT NOT NULL,
  skill TEXT NOT NULL,
  title TEXT NOT NULL,
  minutes INTEGER NOT NULL,
  request_key TEXT UNIQUE,
  state TEXT NOT NULL,
  result_json TEXT,
  error TEXT,
  created_at INTEGER NOT NULL,
  started_at INTEGER,
  ended_at INTEGER
);
CREATE INDEX stage_tasks_job ON stage_tasks(job_id, seq);
