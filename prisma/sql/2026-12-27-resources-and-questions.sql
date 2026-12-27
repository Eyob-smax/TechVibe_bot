-- Adds the tables behind Resources, Interview Questions, and referral unlocks.
-- Only adds: run it once, before the new version.
-- Do not use `prisma db push` on the live database: it also holds tables that
-- are not in schema.prisma, and that command deletes them.
BEGIN;

CREATE TABLE IF NOT EXISTS "Resource" (
    "id" SERIAL NOT NULL,
    "category" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "url" TEXT,
    "note" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Resource_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "Resource_category_createdAt_idx" ON "Resource"("category", "createdAt");

CREATE TABLE IF NOT EXISTS "InterviewQuestion" (
    "id" SERIAL NOT NULL,
    "question" TEXT NOT NULL,
    "options" TEXT[] NOT NULL,
    "correctOptionId" INTEGER NOT NULL,
    "explanation" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "InterviewQuestion_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "Referral" (
    "id" SERIAL NOT NULL,
    "userId" BIGINT NOT NULL,
    "inviteUrl" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Referral_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "Referral_userId_key" ON "Referral"("userId");
CREATE UNIQUE INDEX IF NOT EXISTS "Referral_inviteUrl_key" ON "Referral"("inviteUrl");

CREATE TABLE IF NOT EXISTS "ReferralJoin" (
    "id" SERIAL NOT NULL,
    "referralId" INTEGER NOT NULL,
    "invitedHash" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ReferralJoin_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "ReferralJoin_invitedHash_key" ON "ReferralJoin"("invitedHash");
CREATE INDEX IF NOT EXISTS "ReferralJoin_referralId_idx" ON "ReferralJoin"("referralId");

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'ReferralJoin_referralId_fkey'
    ) THEN
        ALTER TABLE "ReferralJoin"
            ADD CONSTRAINT "ReferralJoin_referralId_fkey"
            FOREIGN KEY ("referralId") REFERENCES "Referral"("id")
            ON DELETE CASCADE ON UPDATE CASCADE;
    END IF;
END $$;

-- Starter seed using interview questions Eyob has already posted on @devwitheyob.
INSERT INTO "InterviewQuestion" ("question", "options", "correctOptionId", "explanation")
SELECT * FROM (
    VALUES
        (
            'Which HTTP method is NOT idempotent?',
            ARRAY['GET', 'PUT', 'POST', 'DELETE'],
            2,
            'POST creates a new resource or side effect each time it is called; GET, PUT, and DELETE are idempotent.'
        ),
        (
            'What will console.log(typeof null) output in JavaScript?',
            ARRAY['"null"', '"object"', '"undefined"', '"boolean"'],
            1,
            'A historic JavaScript bug from its first implementation: null was given the object type tag 0.'
        ),
        (
            'Which is true of a standard signed JWT (JWS)?',
            ARRAY[
                'Its payload is encrypted and unreadable',
                'Anyone can decode the payload, but tampering breaks the signature',
                'It cannot expire without a database lookup',
                'It automatically revokes on logout'
            ],
            1,
            'Standard JWT payloads are Base64URL-encoded, not encrypted. The signature proves integrity, not secrecy.'
        ),
        (
            'What does "optimistic UI update" mean?',
            ARRAY[
                'Caching API responses forever',
                'Updating the UI before the server confirms, and rolling back on error',
                'Retrying failed requests automatically',
                'Rendering only on the client'
            ],
            1,
            'The interface assumes success immediately so it feels instant, then reverts if the request fails.'
        ),
        (
            'One user generates a large PDF and ALL other requests to the async Node.js server become slow. Why?',
            ARRAY[
                'The database ran out of connections',
                'CPU-heavy work is blocking the single Node.js event loop',
                'Async handlers run sequentially',
                'HTTP/1.1 allows one request at a time'
            ],
            1,
            'Marking a handler async does not move synchronous CPU work off the event loop; offload it to a worker thread or queue.'
        )
) AS seed("question", "options", "correctOptionId", "explanation")
WHERE NOT EXISTS (SELECT 1 FROM "InterviewQuestion");

COMMIT;
