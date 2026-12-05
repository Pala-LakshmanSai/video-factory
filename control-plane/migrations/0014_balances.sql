-- The real RunPod ($) and Kie (credits) balances every 5 minutes: what was actually charged in a period is the sum of
-- the drops between snapshots (a rise is a top-up). The dashboard shows it next to the per-video calculation.
CREATE TABLE balances (provider TEXT NOT NULL, at INTEGER NOT NULL, value REAL NOT NULL, PRIMARY KEY (provider, at));
-- where kie_calls.credits came from: 'kie' (Kie reported it), 'balance' (its share of the Kie balance drop in the
-- 5 minutes it was made: Kie reports no credits for music)
ALTER TABLE kie_calls ADD COLUMN credits_src TEXT;
