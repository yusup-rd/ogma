-- Keep create-request identity independent of mutable application details and
-- nullable source-resume links. Older rows retain the existing retry checks.
ALTER TABLE "jobs" ADD COLUMN "creation_fingerprint" CHAR(64);
