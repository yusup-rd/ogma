ALTER TABLE "job_submissions"
    ADD COLUMN "material_origin_id" UUID,
    ADD COLUMN "attachment_attempt_id" UUID;

CREATE UNIQUE INDEX "job_submissions_job_id_attachment_attempt_id_key"
    ON "job_submissions"("job_id", "attachment_attempt_id");
