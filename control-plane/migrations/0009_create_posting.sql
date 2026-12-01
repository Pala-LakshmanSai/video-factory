-- create_posting: 1 while a provider create POST is in flight under jobs.create_claim (set atomically with the fence
-- before every POST, cleared on every definite answer). A claim found with create_posting = 0 cannot hide a pod: the
-- run that took it stopped between POSTs (e.g. the Worker cut a long selection off), so it is released once idle for
-- 90 s instead of holding the job 15 min. Additive; older code ignores it.
ALTER TABLE jobs ADD COLUMN create_posting INTEGER NOT NULL DEFAULT 0;
