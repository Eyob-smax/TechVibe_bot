-- Adds the tables behind Jobs and CV applications.
-- Only adds: run it once, before the new version.
-- Do not use `prisma db push` on the live database.
BEGIN;

CREATE TABLE IF NOT EXISTS "Job" (
    "id" SERIAL NOT NULL,
    "title" TEXT NOT NULL,
    "location" TEXT NOT NULL,
    "compensation" TEXT,
    "details" TEXT NOT NULL,
    "deadline" TEXT,
    "status" TEXT NOT NULL DEFAULT 'open',
    "channelMessageId" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Job_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "Job_status_createdAt_idx"
    ON "Job"("status", "createdAt");

CREATE TABLE IF NOT EXISTS "JobApplication" (
    "id" SERIAL NOT NULL,
    "jobId" INTEGER NOT NULL,
    "applicantId" BIGINT NOT NULL,
    "applicantName" TEXT NOT NULL,
    "applicantUsername" TEXT,
    "cvFileId" TEXT NOT NULL,
    "cvFileName" TEXT NOT NULL,
    "note" TEXT,
    "status" TEXT NOT NULL DEFAULT 'pending',
    "adminComment" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "reviewedAt" TIMESTAMP(3),

    CONSTRAINT "JobApplication_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "JobApplication_jobId_applicantId_key"
    ON "JobApplication"("jobId", "applicantId");

CREATE INDEX IF NOT EXISTS "JobApplication_jobId_status_idx"
    ON "JobApplication"("jobId", "status");

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'JobApplication_jobId_fkey'
    ) THEN
        ALTER TABLE "JobApplication"
            ADD CONSTRAINT "JobApplication_jobId_fkey"
            FOREIGN KEY ("jobId") REFERENCES "Job"("id")
            ON DELETE CASCADE ON UPDATE CASCADE;
    END IF;
END $$;

COMMIT;
