-- Adds optional external application URL to Job so applicants can be directed
-- off-bot while still starting the bot from the channel post.
-- Only adds a nullable column: safe to run before deploying the new version.
-- Do not use `prisma db push` on the live database.
BEGIN;

ALTER TABLE "Job"
    ADD COLUMN IF NOT EXISTS "applyUrl" TEXT;

COMMIT;
