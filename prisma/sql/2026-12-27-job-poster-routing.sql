-- Tracks who submitted/posted a job so CV applications are delivered to both
-- the job poster and the admin.
-- Only adds nullable columns: safe to run before deploying the new version.
-- Do not use `prisma db push` on the live database.
BEGIN;

ALTER TABLE "PendingSubmission"
    ADD COLUMN IF NOT EXISTS "submitterId" BIGINT;

ALTER TABLE "Job"
    ADD COLUMN IF NOT EXISTS "postedById" BIGINT;

CREATE INDEX IF NOT EXISTS "Job_postedById_idx"
    ON "Job"("postedById");

COMMIT;
