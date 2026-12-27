BEGIN;

CREATE TABLE IF NOT EXISTS "BotSubscriber" (
  "userId" BIGINT NOT NULL,
  "alertsEnabled" BOOLEAN NOT NULL DEFAULT true,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "BotSubscriber_pkey" PRIMARY KEY ("userId")
);

CREATE INDEX IF NOT EXISTS "BotSubscriber_alertsEnabled_idx"
  ON "BotSubscriber"("alertsEnabled");

COMMIT;
