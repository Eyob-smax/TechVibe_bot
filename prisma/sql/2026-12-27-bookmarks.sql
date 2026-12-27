BEGIN;

CREATE TABLE IF NOT EXISTS "Bookmark" (
  "id" SERIAL NOT NULL,
  "userId" BIGINT NOT NULL,
  "kind" TEXT NOT NULL,
  "itemId" INTEGER NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "Bookmark_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "Bookmark_userId_kind_itemId_key"
  ON "Bookmark"("userId", "kind", "itemId");

CREATE INDEX IF NOT EXISTS "Bookmark_userId_createdAt_idx"
  ON "Bookmark"("userId", "createdAt");

COMMIT;
