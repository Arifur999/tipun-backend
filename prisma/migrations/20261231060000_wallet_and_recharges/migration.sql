-- CreateEnum
CREATE TYPE "WalletEntryKind" AS ENUM ('RECHARGE', 'SMS', 'CALL', 'REFUND', 'ADJUSTMENT');

-- CreateEnum
CREATE TYPE "PaymentMethod" AS ENUM ('BKASH', 'NAGAD', 'CARD', 'BANK');

-- CreateEnum
CREATE TYPE "RechargeStatus" AS ENUM ('PENDING', 'PAID', 'FAILED', 'CANCELLED');

-- AlterTable
ALTER TABLE "businesses" ADD COLUMN     "balance" DECIMAL(12,2) NOT NULL DEFAULT 0;

-- CreateTable
CREATE TABLE "wallet_entries" (
    "id" UUID NOT NULL,
    "businessId" UUID NOT NULL,
    "kind" "WalletEntryKind" NOT NULL,
    "amount" DECIMAL(12,2) NOT NULL,
    "balanceAfter" DECIMAL(12,2) NOT NULL,
    "reference" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "wallet_entries_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "recharges" (
    "id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "businessId" UUID NOT NULL,
    "userId" UUID,
    "amount" DECIMAL(12,2) NOT NULL,
    "method" "PaymentMethod" NOT NULL,
    "status" "RechargeStatus" NOT NULL DEFAULT 'PENDING',
    "supplierRef" TEXT,
    "settledAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "recharges_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "wallet_entries_reference_key" ON "wallet_entries"("reference");

-- CreateIndex
CREATE INDEX "wallet_entries_businessId_createdAt_idx" ON "wallet_entries"("businessId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "recharges_code_key" ON "recharges"("code");

-- CreateIndex
CREATE UNIQUE INDEX "recharges_supplierRef_key" ON "recharges"("supplierRef");

-- CreateIndex
CREATE INDEX "recharges_businessId_createdAt_idx" ON "recharges"("businessId", "createdAt");

-- CreateIndex
CREATE INDEX "recharges_status_createdAt_idx" ON "recharges"("status", "createdAt");

-- AddForeignKey
ALTER TABLE "wallet_entries" ADD CONSTRAINT "wallet_entries_businessId_fkey" FOREIGN KEY ("businessId") REFERENCES "businesses"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "recharges" ADD CONSTRAINT "recharges_businessId_fkey" FOREIGN KEY ("businessId") REFERENCES "businesses"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "recharges" ADD CONSTRAINT "recharges_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Written by hand: the last line of defence, whatever the code does

-- A balance can never go below zero
ALTER TABLE "businesses" ADD CONSTRAINT "businesses_balance_not_negative" CHECK ("balance" >= 0);
ALTER TABLE "recharges" ADD CONSTRAINT "recharges_amount_positive" CHECK ("amount" > 0);

-- What was written about money stays as it was written
CREATE FUNCTION refuse_change() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Rows in % are only ever added', TG_TABLE_NAME;
END $$;

CREATE TRIGGER wallet_entries_only_added BEFORE UPDATE OR DELETE ON "wallet_entries"
  FOR EACH ROW EXECUTE FUNCTION refuse_change();
