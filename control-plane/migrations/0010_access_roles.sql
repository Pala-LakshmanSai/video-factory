-- Owner controls (2026-12-05): who added / retired each preference, and read-only access keys.
ALTER TABLE prefs ADD COLUMN added_by TEXT;
ALTER TABLE prefs ADD COLUMN retired_by TEXT;
ALTER TABLE access_keys ADD COLUMN role TEXT NOT NULL DEFAULT 'member'; -- 'member' (can change styles) or 'read' (uses only)
