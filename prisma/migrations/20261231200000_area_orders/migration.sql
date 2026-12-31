-- SMS or calls to people in one area, which we ask a supplier for by hand

CREATE TYPE "AreaChannel" AS ENUM ('SMS', 'CALL');

CREATE TYPE "AreaStatus" AS ENUM ('ASKED', 'PRICED', 'ACCEPTED', 'DONE', 'REFUSED', 'CANCELLED');

ALTER TYPE "WalletEntryKind" ADD VALUE 'AREA';

CREATE TABLE "area_orders" (
    "id" UUID NOT NULL,
    "businessId" UUID NOT NULL,
    "userId" UUID,
    "channel" "AreaChannel" NOT NULL,
    "district" TEXT NOT NULL,
    "places" TEXT,
    "text" TEXT,
    "voiceId" UUID,
    "people" INTEGER NOT NULL,
    "startAt" TIMESTAMPTZ(3),
    "note" TEXT,
    "status" "AreaStatus" NOT NULL DEFAULT 'ASKED',
    "offerPeople" INTEGER,
    "offerTotal" DECIMAL(12,2),
    "offerNote" TEXT,
    "offerUntil" TIMESTAMPTZ(3),
    "cost" DECIMAL(12,2),
    "acceptedAt" TIMESTAMPTZ(3),
    "reached" INTEGER,
    "spent" DECIMAL(12,2),
    "settledAt" TIMESTAMPTZ(3),
    "refusedFor" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "area_orders_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "area_orders_businessId_createdAt_idx" ON "area_orders"("businessId", "createdAt");

CREATE INDEX "area_orders_status_updatedAt_idx" ON "area_orders"("status", "updatedAt");

CREATE INDEX "area_orders_voiceId_idx" ON "area_orders"("voiceId");

ALTER TABLE "area_orders" ADD CONSTRAINT "area_orders_businessId_fkey" FOREIGN KEY ("businessId") REFERENCES "businesses"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "area_orders" ADD CONSTRAINT "area_orders_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "area_orders" ADD CONSTRAINT "area_orders_voiceId_fkey" FOREIGN KEY ("voiceId") REFERENCES "voices"("id") ON DELETE SET NULL ON UPDATE CASCADE;

