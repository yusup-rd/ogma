-- AlterTable
ALTER TABLE "job_submissions" ADD COLUMN     "resume_id" UUID;

-- AlterTable
ALTER TABLE "jobs" ADD COLUMN     "applied_on" DATE,
ADD COLUMN     "interview_round" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "status_history" JSONB NOT NULL DEFAULT '[]';

-- CreateIndex
CREATE INDEX "job_submissions_resume_id_idx" ON "job_submissions"("resume_id");

-- AddForeignKey
ALTER TABLE "job_submissions" ADD CONSTRAINT "job_submissions_resume_id_fkey" FOREIGN KEY ("resume_id") REFERENCES "resumes"("id") ON DELETE SET NULL ON UPDATE CASCADE;
UPDATE "job_submissions" AS submission SET "resume_id" = checkpoint."resume_id" FROM "resume_checkpoints" AS checkpoint WHERE submission."checkpoint_id" = checkpoint."id";
