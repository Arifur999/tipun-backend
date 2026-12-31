-- Texts we do not allow, for a Super Admin to look at, and customers who may not send until that happened

CREATE TYPE "FlagKind" AS ENUM ('CAMPAIGN', 'API', 'VOICE');

CREATE TYPE "FlagEnding" AS ENUM ('FINE', 'WARNED', 'SUSPENDED');

ALTER TABLE "businesses" ADD COLUMN "heldAt" TIMESTAMPTZ(3);

CREATE TABLE "flags" (
    "id" UUID NOT NULL,
    "businessId" UUID NOT NULL,
    "kind" "FlagKind" NOT NULL,
    "rule" TEXT NOT NULL,
    "text" TEXT NOT NULL,
    "times" INTEGER NOT NULL DEFAULT 1,
    "userId" UUID,
    "apiKeyId" UUID,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "closedAt" TIMESTAMPTZ(3),
    "ending" "FlagEnding",
    "reason" TEXT,

    CONSTRAINT "flags_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "flags_businessId_closedAt_lastAt_idx" ON "flags"("businessId", "closedAt", "lastAt");

CREATE INDEX "flags_closedAt_idx" ON "flags"("closedAt");

ALTER TABLE "flags" ADD CONSTRAINT "flags_businessId_fkey" FOREIGN KEY ("businessId") REFERENCES "businesses"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "flags" ADD CONSTRAINT "flags_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "flags" ADD CONSTRAINT "flags_apiKeyId_fkey" FOREIGN KEY ("apiKeyId") REFERENCES "api_keys"("id") ON DELETE SET NULL ON UPDATE CASCADE;
