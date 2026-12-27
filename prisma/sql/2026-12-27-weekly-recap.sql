BEGIN;

CREATE TABLE IF NOT EXISTS "WeeklyRecap" (
  "id" SERIAL NOT NULL,
  "weekKey" TEXT NOT NULL,
  "summary" TEXT,
  "html" TEXT NOT NULL,
  "itemCount" INTEGER NOT NULL DEFAULT 0,
  "sentToAdminAt" TIMESTAMP(3),
  "postedMessageId" INTEGER,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "WeeklyRecap_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "WeeklyRecap_weekKey_key"
  ON "WeeklyRecap"("weekKey");

COMMIT;
