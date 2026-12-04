-- Usage dashboard detail (owner, 2026-12-05): which machine and job folder each job came from, and the credits Kie.ai
-- reports for each finished generation (read from its record-info answer as it passes through the proxy).
ALTER TABLE jobs ADD COLUMN client TEXT;
ALTER TABLE jobs ADD COLUMN project TEXT;
ALTER TABLE kie_calls ADD COLUMN host TEXT;
ALTER TABLE kie_calls ADD COLUMN credits REAL;
ALTER TABLE kie_calls ADD COLUMN state TEXT;
CREATE INDEX kie_calls_task ON kie_calls (task_id);
