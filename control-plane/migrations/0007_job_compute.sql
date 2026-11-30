-- Per-job compute request: "gpu" makes the selector skip CPU pods (footage bundles that render 3D in Blender Cycles,
-- ~15x faster on a GPU than on a 32-vCPU CPU pod). NULL = the default tier order (CPU first).
-- Additive: older Workers ignore the column.
ALTER TABLE jobs ADD COLUMN compute TEXT;
