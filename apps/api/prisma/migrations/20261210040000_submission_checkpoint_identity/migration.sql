-- Preserve replay identity when deleting a source checkpoint clears its FK.
ALTER TABLE "job_submissions" ADD COLUMN "checkpoint_origin_id" UUID;
UPDATE "job_submissions"
SET "checkpoint_origin_id" = "checkpoint_id"
WHERE "checkpoint_id" IS NOT NULL;
