-- Posting dates and reminders for jobs, job alert choices, and monthly thanks.
-- Only adds columns and one table: safe to run before deploying the new version.
-- Do not use `prisma db push` on the live database.
BEGIN;

ALTER TABLE "Job"
    ADD COLUMN IF NOT EXISTS "postedAt" TIMESTAMP(3),
    ADD COLUMN IF NOT EXISTS "remindedAt" TIMESTAMP(3),
    ADD COLUMN IF NOT EXISTS "askedAt" TIMESTAMP(3);

ALTER TABLE "BotSubscriber"
    ADD COLUMN IF NOT EXISTS "jobAlerts" TEXT NOT NULL DEFAULT 'all',
    ADD COLUMN IF NOT EXISTS "jobTopics" TEXT[] DEFAULT ARRAY[]::TEXT[],
    ADD COLUMN IF NOT EXISTS "askedJobsAt" TIMESTAMP(3),
    ADD COLUMN IF NOT EXISTS "showName" BOOLEAN;

CREATE TABLE IF NOT EXISTS "MonthlyThanks" (
    "month" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "MonthlyThanks_pkey" PRIMARY KEY ("month")
);

COMMIT;
