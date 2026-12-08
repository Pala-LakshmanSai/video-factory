-- Video timers (owner, 2026-12-08): when each video was started (`vf timer start <job folder>`, first mark wins).
-- A video without a mark starts at its first logged activity; it finishes when its last final render is done.
CREATE TABLE video_starts (by TEXT NOT NULL, folder TEXT NOT NULL, at INTEGER NOT NULL, title TEXT, PRIMARY KEY (by, folder));
