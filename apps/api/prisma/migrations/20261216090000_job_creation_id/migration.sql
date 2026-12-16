ALTER TABLE "jobs"
ADD COLUMN "creation_id" UUID NOT NULL DEFAULT gen_random_uuid();
