-- Adds anonymous daily usage counters and contributor attribution on submissions.
-- Only adds: run it once, before the new version.
-- Do not use `prisma db push` on the live database.
BEGIN;

ALTER TABLE "PendingSubmission"
    ADD COLUMN IF NOT EXISTS "contributor" TEXT;

CREATE TABLE IF NOT EXISTS "BotStat" (
    "day" TEXT NOT NULL,
    "event" TEXT NOT NULL,
    "target" TEXT NOT NULL DEFAULT '',
    "count" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "BotStat_pkey" PRIMARY KEY ("day", "event", "target")
);

CREATE INDEX IF NOT EXISTS "BotStat_event_day_idx"
    ON "BotStat"("event", "day");

COMMIT;
