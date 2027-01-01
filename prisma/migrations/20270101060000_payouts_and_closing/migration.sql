-- Money a customer wants back, and accounts that are closed

ALTER TYPE "WalletEntryKind" ADD VALUE 'PAYOUT';

CREATE TYPE "PayoutStatus" AS ENUM ('WAITING', 'SENT', 'REFUSED');

CREATE TABLE "payouts" (
    "id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "businessId" UUID NOT NULL,
    "userId" UUID,
    "amount" DECIMAL(12,2) NOT NULL,
    "status" "PayoutStatus" NOT NULL DEFAULT 'WAITING',
    "fee" DECIMAL(12,2),
    "reference" TEXT,
    "reason" TEXT,
    "settledAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "payouts_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "payouts_amount_more_than_zero" CHECK ("amount" > 0),
    CONSTRAINT "payouts_fee_within_amount" CHECK ("fee" >= 0 AND "fee" <= "amount")
);

CREATE UNIQUE INDEX "payouts_code_key" ON "payouts"("code");

CREATE INDEX "payouts_businessId_createdAt_idx" ON "payouts"("businessId", "createdAt");

CREATE INDEX "payouts_status_createdAt_idx" ON "payouts"("status", "createdAt");

ALTER TABLE "payouts" ADD CONSTRAINT "payouts_businessId_fkey" FOREIGN KEY ("businessId") REFERENCES "businesses"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "payouts" ADD CONSTRAINT "payouts_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "businesses" ADD COLUMN "closedAt" TIMESTAMPTZ(3),
ADD COLUMN "erasedAt" TIMESTAMPTZ(3);

CREATE INDEX "businesses_closedAt_idx" ON "businesses"("closedAt");

ALTER TABLE "users" ADD COLUMN "oldPhone" TEXT;
