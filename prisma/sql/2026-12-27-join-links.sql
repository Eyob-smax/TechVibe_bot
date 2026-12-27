-- Adds the tables behind /links. Only adds: run it once, before the new version.
-- Do not use `prisma db push` on the live database: it also holds tables that
-- are not in schema.prisma, and that command deletes them.
BEGIN;

-- CreateTable
CREATE TABLE "JoinLink" (
    "id" SERIAL NOT NULL,
    "name" TEXT NOT NULL,
    "url" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "JoinLink_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ChannelJoin" (
    "id" SERIAL NOT NULL,
    "date" TIMESTAMP(3) NOT NULL,
    "linkId" INTEGER,

    CONSTRAINT "ChannelJoin_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "JoinLink_name_key" ON "JoinLink"("name");

-- CreateIndex
CREATE UNIQUE INDEX "JoinLink_url_key" ON "JoinLink"("url");

-- CreateIndex
CREATE INDEX "ChannelJoin_linkId_date_idx" ON "ChannelJoin"("linkId", "date");

-- AddForeignKey
ALTER TABLE "ChannelJoin" ADD CONSTRAINT "ChannelJoin_linkId_fkey" FOREIGN KEY ("linkId") REFERENCES "JoinLink"("id") ON DELETE SET NULL ON UPDATE CASCADE;

COMMIT;
