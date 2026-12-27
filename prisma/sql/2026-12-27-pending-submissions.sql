-- Adds the moderation queue table for community submissions.
-- Only adds: run it once, before the new version.
-- Do not use `prisma db push` on the live database.
BEGIN;

CREATE TABLE IF NOT EXISTS "PendingSubmission" (
    "id" SERIAL NOT NULL,
    "kind" TEXT NOT NULL,
    "payload" JSONB NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'pending',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PendingSubmission_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "PendingSubmission_status_createdAt_idx"
    ON "PendingSubmission"("status", "createdAt");

COMMIT;
