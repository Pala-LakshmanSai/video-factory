-- Style "stage" (vf stage): the files a pod returned, {files: {path: {sha256, size}}, seconds}. NULL for other styles.
-- Additive: older Workers ignore the column.
ALTER TABLE jobs ADD COLUMN result_json TEXT;
