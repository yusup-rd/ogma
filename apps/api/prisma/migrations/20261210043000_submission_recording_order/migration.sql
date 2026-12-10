-- Existing snapshots keep their historical fallback order. New snapshots carry
-- the application revision that recorded them, independent of timestamp ties.
ALTER TABLE "job_submissions" ADD COLUMN "job_revision" INTEGER;
CREATE UNIQUE INDEX "job_submissions_job_id_job_revision_key"
ON "job_submissions"("job_id", "job_revision");
