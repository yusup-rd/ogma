CREATE TABLE "job_materials" (
  "id" UUID PRIMARY KEY,
  "job_id" UUID NOT NULL REFERENCES "jobs"("id") ON DELETE CASCADE,
  "version" INTEGER NOT NULL,
  "kind" TEXT NOT NULL,
  "payload" JSONB NOT NULL,
  UNIQUE ("job_id", "version")
);
