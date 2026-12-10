-- CreateTable
CREATE TABLE "jobs" (
    "id" UUID NOT NULL,
    "owner_id" UUID NOT NULL,
    "company" TEXT NOT NULL,
    "role" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "posting_url" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "revision" INTEGER NOT NULL DEFAULT 1,
    "archived" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "jobs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "job_submissions" (
    "id" UUID NOT NULL,
    "job_id" UUID NOT NULL,
    "checkpoint_id" UUID,
    "checkpoint_name" TEXT NOT NULL,
    "resume_title" TEXT NOT NULL,
    "draft_revision" INTEGER NOT NULL,
    "document" JSONB NOT NULL,
    "resolved" JSONB NOT NULL,
    "layout_version" INTEGER NOT NULL,
    "company" TEXT NOT NULL,
    "role" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "posting_url" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "job_submissions_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "jobs_owner_id_archived_updated_at_idx" ON "jobs"("owner_id", "archived", "updated_at");

-- CreateIndex
CREATE INDEX "job_submissions_job_id_created_at_idx" ON "job_submissions"("job_id", "created_at");

-- CreateIndex
CREATE INDEX "job_submissions_checkpoint_id_idx" ON "job_submissions"("checkpoint_id");

-- AddForeignKey
ALTER TABLE "jobs" ADD CONSTRAINT "jobs_owner_id_fkey" FOREIGN KEY ("owner_id") REFERENCES "owners"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "job_submissions" ADD CONSTRAINT "job_submissions_job_id_fkey" FOREIGN KEY ("job_id") REFERENCES "jobs"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "job_submissions" ADD CONSTRAINT "job_submissions_checkpoint_id_fkey" FOREIGN KEY ("checkpoint_id") REFERENCES "resume_checkpoints"("id") ON DELETE SET NULL ON UPDATE CASCADE;
