-- Shared assets (`vf assets publish`: whisper model, sound library) live under footage/ but must never expire with job
-- bundles: the footage cleanup (3 days after last use) skips every sha listed here. Lost once, 2026-12-04.
CREATE TABLE kept_footage (sha TEXT PRIMARY KEY, label TEXT NOT NULL, at INTEGER NOT NULL);
