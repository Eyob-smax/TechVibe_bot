-- The daily interview questions: their order, who plays, and the answers.
-- Only adds columns and tables: safe to run before deploying the new version.
-- Do not use `prisma db push` on the live database.
BEGIN;

ALTER TABLE "InterviewQuestion"
    ADD COLUMN IF NOT EXISTS "position" INTEGER,
    ADD COLUMN IF NOT EXISTS "topic" TEXT,
    ADD COLUMN IF NOT EXISTS "source" TEXT,
    ADD COLUMN IF NOT EXISTS "askedOn" TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS "InterviewQuestion_position_key" ON "InterviewQuestion"("position");
CREATE INDEX IF NOT EXISTS "InterviewQuestion_askedOn_idx" ON "InterviewQuestion"("askedOn");

CREATE TABLE IF NOT EXISTS "QuizPlayer" (
    "userId" BIGINT NOT NULL,
    "name" TEXT NOT NULL,
    "showName" BOOLEAN NOT NULL DEFAULT true,
    "streak" INTEGER NOT NULL DEFAULT 0,
    "bestStreak" INTEGER NOT NULL DEFAULT 0,
    "lastDay" TEXT,
    "savedOn" TEXT,
    "lastPlayed" TEXT,
    "remindHour" INTEGER DEFAULT 18,
    "remindedOn" TEXT,
    "lastCallOn" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "QuizPlayer_pkey" PRIMARY KEY ("userId")
);

CREATE TABLE IF NOT EXISTS "QuizAnswer" (
    "userId" BIGINT NOT NULL,
    "questionId" INTEGER NOT NULL,
    "day" TEXT NOT NULL,
    "choice" INTEGER NOT NULL,
    "correct" BOOLEAN NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "QuizAnswer_pkey" PRIMARY KEY ("userId","questionId")
);

CREATE INDEX IF NOT EXISTS "QuizAnswer_day_idx" ON "QuizAnswer"("day");

COMMIT;
