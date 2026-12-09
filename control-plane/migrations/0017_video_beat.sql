-- Video timers: the Claude session working on a video and its last heartbeat (a tool call in that session), so a
-- video counts as running only while its session works or a pod job of it is active.
ALTER TABLE video_starts ADD COLUMN session TEXT;
ALTER TABLE video_starts ADD COLUMN beat INTEGER;
CREATE INDEX video_starts_session ON video_starts (session);
